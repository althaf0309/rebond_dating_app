import { useState } from 'react';
import { Image, Pressable, View } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useQueryClient } from '@tanstack/react-query';
import { dobSchema, KYC_REJECT_REASONS, PAN } from '@app/shared';
import type { Me } from '@app/shared';
import { api } from '../lib/api';
import { useMe } from '../lib/data';
import { label, useI18n } from '../lib/i18n';
import type { ScreenProps } from '../lib/nav';
import { pickPhotos, takePhoto } from '../lib/photo';
import type { Picked } from '../lib/photo';
import { font, useTheme } from '../lib/theme';
import { Button, Field, Loading, Notice, Page, row, Txt, useAction, useToast } from '../ui/kit';

/**
 * KYC for taking paid calls: PAN number, name and date of birth as on the card, and a photo of it.
 * Needs the selfie check first, since the team compares the card's photo with the verified selfie.
 */
export function Kyc({ navigation }: ScreenProps<'Kyc'>) {
  const { t, lang } = useI18n(), c = useTheme(), { data: me } = useMe(), client = useQueryClient(), toast = useToast(), { busy, run } = useAction();
  const [pan, setPan] = useState(''), [name, setName] = useState('');
  const [d, setD] = useState(''), [m, setM] = useState(''), [y, setY] = useState('');
  const [card, setCard] = useState<Picked | null>(null), [consent, setConsent] = useState(false);
  if (!me) return <Loading />;
  const { status, rejectReason, panLast4 } = me.kyc;
  if (status === 'APPROVED') {
    const recheck = () => void run(async () => {
      const next = await api<Me>('POST', '/me/kyc/check');
      client.setQueryData(['me'], next);
      void client.invalidateQueries({ queryKey: ['earnings'] });
      toast(t(next.kyc.aadhaarLinked ? 'kycLinkedNow' : 'kycStillUnlinked'));
    });
    return (
      <Notice icon="shield-checkmark-outline" title={t('kycDoneTitle')} body={t('kycDoneBody', { last4: panLast4 ?? '', name: me.kyc.name ?? '' })}>
        {me.kyc.aadhaarLinked === false && <>
          <Txt color={c.danger} style={{ textAlign: 'center' }}>{t('kycUnlinked')}</Txt>
          <Button kind="sky" icon="refresh-outline" label={t('kycCheckAgain')} busy={busy} onPress={recheck} />
        </>}
      </Notice>
    );
  }
  if (status === 'PENDING') return <Notice icon="time-outline" title={t('kycPendingTitle')} body={t('kycPendingBody')} />;
  if (!me.verified) {
    const waiting = me.verification.status === 'PENDING';
    return (
      <Notice icon="camera-outline" title={t('kycTitle')} body={t(waiting ? 'kycSelfieWait' : 'kycSelfieFirst')}>
        {!waiting && <Button label={t('kycSelfieGo')} onPress={() => navigation.navigate('Verify')} />}
      </Notice>
    );
  }

  const dateOfBirth = `${y}-${m.padStart(2, '0')}-${d.padStart(2, '0')}`;
  const panOk = PAN.test(pan), ready = panOk && name.trim().length >= 2 && dobSchema.safeParse(dateOfBirth).success && !!card && consent;
  const choose = (camera: boolean) => void run(async () => {
    const got = camera ? await takePhoto() : await pickPhotos(1);
    if (got === 'denied') toast(t('kycCameraDenied'));
    else if (got[0]) setCard(got[0]);
  });
  const send = () => void run(async () => {
    const form = new FormData();
    form.append('photo', card!.blob, 'pan.jpg');
    form.append('pan', pan); form.append('name', name.trim()); form.append('dateOfBirth', dateOfBirth); form.append('consent', 'true');
    client.setQueryData(['me'], await api<Me>('POST', '/me/kyc', form));
    toast(t('kycSent'));
  });
  const part = (text: string, value: string, set: (v: string) => void, len: number, hint: string) => (
    <View style={{ flex: len === 4 ? 1.4 : 1 }}><Field label={text} value={value} onChangeText={(v) => set(v.replace(/\D/g, ''))} placeholder={hint} keyboardType="number-pad" maxLength={len} style={{ minWidth: 0, width: '100%' }} /></View>
  );

  return (
    <Page top={false} footer={<Button kind="sky" icon="shield-checkmark-outline" label={t('kycSend')} busy={busy} disabled={!ready} onPress={send} />}>
      <Txt kind="display">{t('kycTitle')}</Txt>
      {status === 'REJECTED' && <Txt color={c.danger}>{t('kycAgain', { reason: label(KYC_REJECT_REASONS, rejectReason ?? 'UNCLEAR', lang) })}</Txt>}
      <Txt color={c.soft}>{t('kycIntro')}</Txt>

      <Field label={t('kycPan')} value={pan} onChangeText={(v) => setPan(v.toUpperCase().replace(/[^A-Z0-9]/g, ''))} placeholder="ABCPE1234F"
        autoCapitalize="characters" autoCorrect={false} maxLength={10} note={t('kycPanNote')}
        style={[{ fontFamily: font.bold, letterSpacing: 2 }, pan.length === 10 && !panOk && { borderColor: c.danger }]} />
      <Field label={t('kycName')} value={name} onChangeText={setName} autoCapitalize="characters" autoCorrect={false} maxLength={100} autoComplete="name" />
      <View style={{ gap: 8 }}>
        <Txt kind="strong">{t('kycDob')}</Txt>
        <View style={row}>{part(t('day'), d, setD, 2, '14')}{part(t('month'), m, setM, 2, '08')}{part(t('year'), y, setY, 4, '1998')}</View>
        <Txt kind="small" color={c.soft}>{t('kycDobNote')}</Txt>
      </View>

      <View style={{ gap: 10 }}>
        <Txt kind="strong">{t('kycPhoto')}</Txt>
        {card && <Image source={{ uri: card.uri }} accessibilityLabel={t('kycPhoto')} resizeMode="contain"
          style={{ width: '100%', aspectRatio: 1.58, borderRadius: 16, backgroundColor: c.raised }} />}
        <View style={[row, { gap: 10 }]}>
          <Button kind={card ? 'quiet' : 'primary'} icon="camera-outline" label={t('kycTakePhoto')} disabled={busy} onPress={() => choose(true)} style={{ flex: 1 }} />
          <Button kind="quiet" icon="image-outline" label={t('kycChoose')} disabled={busy} onPress={() => choose(false)} style={{ flex: 1 }} />
        </View>
        <Txt kind="small" color={c.soft}>{t('kycPhotoNote')}</Txt>
      </View>

      <Pressable accessibilityRole="checkbox" accessibilityState={{ checked: consent }} onPress={() => setConsent(!consent)}
        style={({ pressed }) => [row, { alignItems: 'flex-start', paddingVertical: 6, opacity: pressed ? 0.7 : 1 }]}>
        <Ionicons name={consent ? 'checkbox' : 'square-outline'} size={24} color={consent ? c.accent : c.soft} />
        <Txt style={{ flex: 1 }}>{t('kycConsent')}</Txt>
      </Pressable>
    </Page>
  );
}
