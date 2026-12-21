package expo.modules.documentreader

import android.net.Uri
import com.google.mlkit.vision.common.InputImage
import com.google.mlkit.vision.text.TextRecognition
import com.google.mlkit.vision.text.latin.TextRecognizerOptions
import expo.modules.kotlin.Promise
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class DocumentReaderModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("TukuaDocumentReader")
    AsyncFunction("read") { source: String, promise: Promise ->
      val context = requireNotNull(appContext.reactContext)
      val uri = Uri.parse(source)
      require(uri.scheme == "file" || uri.scheme == "content")
      val image = InputImage.fromFilePath(context, uri)
      val client = TextRecognition.getClient(TextRecognizerOptions.DEFAULT_OPTIONS)
      client.process(image)
        .addOnSuccessListener { text -> promise.resolve(text.text) }
        .addOnFailureListener { promise.reject("READ_FAILED", "Could not read the document", null) }
        .addOnCompleteListener { client.close() }
    }
  }
}
