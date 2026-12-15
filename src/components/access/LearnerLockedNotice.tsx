/** Inline notice for a screen whose request got the server's 402 (learner plan not active), with Subscribe. */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useLearnerAccess } from '../../context/LearnerAccessContext';

export function isLearnerLockedError(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === 'learner_access_required';
}

export function LearnerLockedNotice({ message }: { message: string }) {
  const { openSubscribe, access } = useLearnerAccess();
  if (access.paid_by_school) {
    // The school pays on its fee invoices: no checkout here; the app opens once the school's line is paid.
    return (
      <View style={{ padding: 16, gap: 8, alignItems: 'center' }}>
        <Text style={{ textAlign: 'center', fontSize: 15, fontWeight: '600' }}>Paid by your school</Text>
        <Text style={{ textAlign: 'center', fontSize: 13, color: '#475569' }}>
          Your school pays for the Tukua app and courses on the school fees. It opens once the fees line is paid.
        </Text>
      </View>
    );
  }
  return (
    <View style={{ padding: 16, gap: 12, alignItems: 'center' }}>
      <Text style={{ textAlign: 'center', fontSize: 15 }}>{message}</Text>
      <TouchableOpacity
        onPress={openSubscribe}
        accessibilityRole="button"
        style={{ paddingHorizontal: 20, paddingVertical: 10, borderRadius: 999, backgroundColor: '#0f766e' }}
      >
        <Text style={{ color: '#fff', fontWeight: '600' }}>Subscribe</Text>
      </TouchableOpacity>
    </View>
  );
}
