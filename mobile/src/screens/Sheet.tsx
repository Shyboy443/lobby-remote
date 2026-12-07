// Slide-up sheet used for spells, runes and invites.

import React from 'react';
import { Animated, Modal, Pressable, StyleSheet, Text, View, useWindowDimensions } from 'react-native';
import { C, Pressy, s, useEnter } from '../ui.tsx';

export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const v = useEnter(0);
  const { height } = useWindowDimensions();
  return (
    <Modal visible transparent animationType="none" onRequestClose={onClose}>
      <Animated.View style={[StyleSheet.absoluteFill, { backgroundColor: 'rgba(0,0,0,0.65)', opacity: v.interpolate({ inputRange: [0, 1], outputRange: [0, 1], extrapolate: 'clamp' }) }]}>
        <Pressable style={{ flex: 1 }} onPress={onClose} accessibilityLabel="Close" />
      </Animated.View>
      <Animated.View
        style={{
          position: 'absolute', left: 0, right: 0, bottom: 0, maxHeight: height * 0.8,
          backgroundColor: C.card, borderTopLeftRadius: 24, borderTopRightRadius: 24, padding: 18, paddingBottom: 28, gap: 12,
          borderColor: C.borderHi, borderWidth: 1,
          transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [height * 0.6, 0] }) }],
        }}
      >
        <View style={{ alignSelf: 'center', width: 40, height: 4, borderRadius: 2, backgroundColor: C.borderHi }} />
        <View style={[s.row, { justifyContent: 'space-between' }]}>
          <Text style={[s.display, { fontSize: 18 }]}>{title}</Text>
          <Pressy onPress={onClose} style={{ paddingHorizontal: 12, paddingVertical: 6, borderRadius: 999, backgroundColor: C.cardHi }}>
            <Text style={{ color: C.text, fontWeight: '800' }}>Close</Text>
          </Pressy>
        </View>
        {children}
      </Animated.View>
    </Modal>
  );
}
