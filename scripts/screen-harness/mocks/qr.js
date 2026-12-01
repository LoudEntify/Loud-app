import React from 'react';
import { View, Text } from 'react-native';
// A stand-in for the QR picture: a white square that says what it holds.
export default function QRCode({ value, size }) {
  return <View style={{ width: size, height: size, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}><Text style={{ fontSize: 9, color: '#011627', textAlign: 'center' }}>{`QR ${value}`}</Text></View>;
}
