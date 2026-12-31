import { useState } from 'react';
import { KeyboardAvoidingView, Platform, ScrollView, View } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import type { Tokens } from '@app/shared';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { Button, Field, Txt, useAction } from '../ui/kit';

const flower = require('../../assets/flower.png');

export function SignIn({ onSignedIn }: { onSignedIn: (t: Tokens) => Promise<void> }) {
  const { t, lang, setLang } = useI18n(), c = useTheme(), i = useSafeAreaInsets(), { busy, run } = useAction();
  const [phone, setPhone] = useState(''), [code, setCode] = useState(''), [sent, setSent] = useState(false);

  const request = () => run(async () => {
    const r = await api<{ devCode?: string }>('POST', '/auth/otp/request', { phone });
    setCode(r.devCode ?? ''); // only ever returned by a development server
    setSent(true);
  });
  const verify = () => run(async () => onSignedIn(await api<Tokens>('POST', '/auth/otp/verify', { phone, code })));

  return (
    <KeyboardAvoidingView behavior={Platform.OS === 'web' ? undefined : 'padding'} style={{ flex: 1, backgroundColor: c.raised }}>
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ flexGrow: 1 }}>
        <View style={{ height: 300 + i.top, overflow: 'hidden', alignItems: 'center', justifyContent: 'flex-end' }}>
          <Image source={flower} accessible={false} style={{ width: 400, height: 400, marginBottom: -60 }} contentFit="contain" />
          <View style={{ position: 'absolute', top: i.top + 12, right: 16 }}>
            <Button kind="quiet" label={lang === 'en' ? 'മലയാളം' : 'English'} onPress={() => setLang(lang === 'en' ? 'ml' : 'en')} style={{ minHeight: 44, paddingVertical: 6, backgroundColor: c.bg }} />
          </View>
        </View>
        <View style={{ flex: 1, backgroundColor: c.bg, borderTopLeftRadius: 28, borderTopRightRadius: 28, marginTop: -28, padding: 20, paddingTop: 28, paddingBottom: i.bottom + 24, gap: 16 }}>
          <View style={{ width: '100%', maxWidth: 520, alignSelf: 'center', gap: 16 }}>
            <Txt kind="display">{t('tagline')}</Txt>
            {!sent ? (
              <>
                <Field label={t('phoneLabel')} note={t('phoneNote')} value={phone} onChangeText={setPhone} placeholder="98765 43210" keyboardType="phone-pad" autoComplete="tel" maxLength={16} onSubmitEditing={request} />
                <Button label={t('sendCode')} busy={busy} disabled={phone.replace(/\D/g, '').length < 10} onPress={request} />
              </>
            ) : (
              <>
                <Field label={t('codeLabel')} note={t('codeSentTo', { phone })} value={code} onChangeText={(v) => setCode(v.replace(/\D/g, ''))} keyboardType="number-pad" autoComplete="one-time-code" textContentType="oneTimeCode" maxLength={6} autoFocus onSubmitEditing={verify}
                  style={{ fontSize: 28, lineHeight: 34, letterSpacing: 10, paddingVertical: 14 }} />
                <Button label={t('verify')} busy={busy} disabled={code.length !== 6} onPress={verify} />
                <Button kind="plain" label={t('changeNumber')} onPress={() => { setSent(false); setCode(''); }} />
              </>
            )}
            <Txt kind="small" color={c.soft} style={{ textAlign: 'center' }}>{t('adults')}</Txt>
          </View>
        </View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}
