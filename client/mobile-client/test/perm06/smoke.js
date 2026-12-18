// Chỉ dùng qua USB với dữ liệu demo trên localhost.
import { registerRootComponent } from 'expo';
import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { getAndroidId } from 'expo-application';
import { modelName } from 'expo-device';
import * as Location from 'expo-location';
import Play from 'react-native-google-play-integrity';
import {
  createAttendanceClient,
  deviceProofMessage,
  getAttendanceKey,
} from '@gps-attendance/sdk/mobile';

const url = 'http://127.0.0.1:59106';
async function run(show) {
  let stage = 'init';
  const progress = (step) => {
    stage = step;
    show(step);
    console.log('PERM06 ' + step);
  };
  try {
    const request = async (path, token, body) => {
      const response = await fetch(url + path, {
        method: body ? 'POST' : 'GET',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: 'Bearer ' + token } : {}),
        },
        body: JSON.stringify(body),
      });
      const json = await response.json();
      if (!response.ok || !json.success)
        throw Error(json.code || String(response.status));
      return json.data;
    };
    const login = (kind, username) =>
      request('/v2/' + kind + '/auth/login', null, {
        username,
        password: username,
      });
    progress('Login');
    const { accessToken } = await login('user', 'participant01');
    const { accessToken: owner } = await login('admin', 'organizer01');
    const http = {
      get: (path) => request(path, accessToken),
      post: (path, body) => request(path, accessToken, body || {}),
    };
    const me = await http.get('/v2/users/me');
    if (!me.permissions.includes('attendance.checkin'))
      throw Error('permission');
    progress('GPS');
    if (!(await Location.requestForegroundPermissionsAsync()).granted)
      throw Error('permission');
    async function locate() {
      const value = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.High,
      });
      const { latitude, longitude, accuracy } = value.coords;
      return {
        latitude,
        longitude,
        accuracy: accuracy ?? 9999,
        timestamp: Math.round(value.timestamp),
        isMockLocation: value.mocked ?? false,
      };
    }
    const position = await locate();
    progress('Play Integrity');
    await Play.prepareStandardIntegrityTokenProvider(
      process.env.EXPO_PUBLIC_GOOGLE_CLOUD_PROJECT_NUMBER,
    );
    progress('Android Keystore');
    const key = getAttendanceKey();
    const publicKey = await key.publicKey();
    const device = {
      platform: 'android',
      model: modelName || 'Android',
      deviceId: getAndroidId(),
    };
    async function proof({ userId, nonce }, payload) {
      const signature = await key.sign(
        deviceProofMessage(userId, nonce, device, publicKey, payload),
      );
      return {
        publicKey,
        nonce,
        signature,
        integrityToken: payload
          ? await Play.requestStandardIntegrityToken(nonce)
          : null,
      };
    }
    const challenge = await http.post('/v2/devices/challenge');
    await http.post('/v2/devices/register', {
      device,
      integrity: await proof(challenge),
    });
    progress('Session');
    const session = await request('/v2/attendance-sessions', owner, {
      title: 'SDK-06 USB',
      latitude: +position.latitude.toFixed(3),
      longitude: +position.longitude.toFixed(3),
      radius: 150,
      openAt: new Date(Date.now() - 10000).toISOString(),
      closeAt: new Date(Date.now() + 180000).toISOString(),
      participantCriteria: { codeFilter: { include: [me.code], exclude: [] } },
    });
    const sdk = createAttendanceClient(http, {
      getPublicKey: async () => publicKey,
      getLocation: locate,
      getDevice: async () => device,
      getIntegrity: (input) => proof(input, input),
      report: (m) =>
        console.log(
          'PERM06 metrics ' +
            JSON.stringify({
              api: m.apiMs,
              gps: m.gpsMs,
              integrity: m.integrityMs,
              sign: m.signatureMs,
              challenges: m.challenges,
            }),
        ),
    });
    if (!(await sdk.getSessions()).some((s) => s.id === session.id))
      throw Error('roster');
    progress('Check-in');
    const result = await sdk.checkIn(session.id);
    progress(result.status + ' ' + (result.reasons || []).join(','));
  } catch (error) {
    const code = String(error.message);
    progress(
      'FAIL ' + stage + ' ' + (/^[A-Z0-9_ ]+$/.test(code) ? code : error.name),
    );
  }
}
function Smoke() {
  const [message, show] = useState('SDK-06');
  useEffect(() => {
    void run(show);
  }, []);
  return (
    <View
      style={{
        flex: 1,
        justifyContent: 'center',
        padding: 32,
        backgroundColor: '#11263f',
      }}
    >
      <Text style={{ color: 'white', fontSize: 25 }}>SDK-06 · USB</Text>
      <Text style={{ color: '#8CE3CB', fontSize: 23 }}>{message}</Text>
    </View>
  );
}
registerRootComponent(Smoke);
