/** Inline notice for a screen whose request got the server's 402 (learner plan not active), with Subscribe. */
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useLearnerAccess } from '../../context/LearnerAccessContext';

export function isLearnerLockedError(e: unknown): boolean {
  return (e as { code?: string } | null)?.code === 'learner_access_required';
}

export function LearnerLockedNotice({ message }: { message: string }) {
  const { openSubscribe } = useLearnerAccess();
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
