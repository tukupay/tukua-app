package expo.modules.smsuserconsent

import android.app.Activity
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.os.Build
import android.util.Log
import com.google.android.gms.auth.api.phone.SmsRetriever
import com.google.android.gms.common.api.CommonStatusCodes
import com.google.android.gms.common.api.Status
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Google's SMS User Consent API: for the next 5 minutes, when an SMS with a one-time code arrives,
 * Android asks the person "Allow Tukua to read this message?". If they tap Allow, the text of that one
 * message comes to JS as "onSmsMessage". No SMS permission and no change to the SMS text are needed.
 */
class SmsUserConsentModule : Module() {
  private var receiver: BroadcastReceiver? = null

  private val context: Context?
    get() = appContext.reactContext?.applicationContext

  override fun definition() = ModuleDefinition {
    Name("SmsUserConsent")

    Events("onSmsMessage")

    AsyncFunction("start") {
      val ctx = context ?: return@AsyncFunction false
      register(ctx)
      SmsRetriever.getClient(ctx).startSmsUserConsent(null)
        .addOnFailureListener { e -> Log.w(TAG, "startSmsUserConsent failed: ${e.message}") }
      true
    }

    Function("stop") {
      unregister()
    }

    OnActivityResult { _, payload ->
      if (payload.requestCode != REQUEST_CODE) return@OnActivityResult
      unregister()
      if (payload.resultCode == Activity.RESULT_OK) {
        val message = payload.data?.getStringExtra(SmsRetriever.EXTRA_SMS_MESSAGE)
        if (!message.isNullOrEmpty()) sendEvent("onSmsMessage", mapOf("message" to message))
      }
    }

    OnDestroy {
      unregister()
    }
  }

  private fun register(ctx: Context) {
    if (receiver != null) return
    val r = object : BroadcastReceiver() {
      override fun onReceive(c: Context?, intent: Intent?) {
        if (intent?.action != SmsRetriever.SMS_RETRIEVED_ACTION) return
        val extras = intent.extras ?: return
        @Suppress("DEPRECATION")
        val status = extras.get(SmsRetriever.EXTRA_STATUS) as? Status ?: return
        if (status.statusCode != CommonStatusCodes.SUCCESS) return // TIMEOUT after 5 minutes: nothing to do
        @Suppress("DEPRECATION")
        val consent = extras.getParcelable<Intent>(SmsRetriever.EXTRA_CONSENT_INTENT) ?: return
        if (!isSafeConsentIntent(c ?: ctx, consent)) return
        val activity = appContext.currentActivity ?: return
        try {
          activity.startActivityForResult(consent, REQUEST_CODE)
        } catch (e: Exception) {
          Log.w(TAG, "consent sheet failed: ${e.message}")
        }
      }
    }
    val filter = IntentFilter(SmsRetriever.SMS_RETRIEVED_ACTION)
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      ctx.registerReceiver(r, filter, SmsRetriever.SEND_PERMISSION, null, Context.RECEIVER_EXPORTED)
    } else {
      ctx.registerReceiver(r, filter, SmsRetriever.SEND_PERMISSION, null)
    }
    receiver = r
  }

  private fun unregister() {
    val r = receiver ?: return
    receiver = null
    try {
      context?.unregisterReceiver(r)
    } catch (_: Exception) {
      /* already gone */
    }
  }

  /** Only start Google Play services' own consent screen, and never pass on URI grants (intent redirection). */
  private fun isSafeConsentIntent(ctx: Context, intent: Intent): Boolean {
    val component = intent.resolveActivity(ctx.packageManager) ?: return false
    if (component.packageName != "com.google.android.gms") return false
    val grants = Intent.FLAG_GRANT_READ_URI_PERMISSION or Intent.FLAG_GRANT_WRITE_URI_PERMISSION
    return (intent.flags and grants) == 0
  }

  companion object {
    private const val TAG = "SmsUserConsent"
    private const val REQUEST_CODE = 24051
  }
}
