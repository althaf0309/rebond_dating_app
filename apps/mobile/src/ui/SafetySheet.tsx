import { ReactNode, useState } from 'react';
import { View } from 'react-native';
import { useQueryClient } from '@tanstack/react-query';
import { LIMITS, REPORT_REASONS } from '@app/shared';
import { api } from '../lib/api';
import { useI18n } from '../lib/i18n';
import { useTheme } from '../lib/theme';
import { Button, Chips, Field, Sheet, Txt, useAction } from './kit';

type Mode = 'menu' | 'unmatch' | 'block' | 'report';
/** Report, block and (in a chat) unmatch. Always free, always within two taps. */
export function SafetySheet({ userId, open, matched, onClose, onRemoved, extra }: {
  userId: string; open: boolean; matched?: boolean; onClose: () => void; onRemoved: () => void; extra?: ReactNode;
}) {
  const { t } = useI18n(), c = useTheme(), client = useQueryClient(), { busy, run } = useAction();
  const [mode, setMode] = useState<Mode>('menu');
  const [reason, setReason] = useState<(typeof REPORT_REASONS)[number]['id'][]>([]), [details, setDetails] = useState('');
  const close = () => { setMode('menu'); setReason([]); setDetails(''); onClose(); };
  const go = async (fn: () => Promise<unknown>) => {
    if (!(await run(fn))) return;
    for (const k of ['rooms', 'incoming', 'blocks']) void client.invalidateQueries({ queryKey: [k] });
    close(); onRemoved();
  };
  return (
    <Sheet open={open} onClose={close}>
      {mode === 'menu' && <>
        {extra}
        <Button kind="quiet" icon="flag-outline" label={t('report')} onPress={() => setMode('report')} />
        <Button kind="quiet" icon="ban-outline" label={t('block')} onPress={() => setMode('block')} />
        {matched && <Button kind="quiet" icon="heart-dislike-outline" label={t('unmatch')} onPress={() => setMode('unmatch')} />}
      </>}
      {(mode === 'block' || mode === 'unmatch') && <>
        <Txt kind="title">{t(mode)}</Txt><Txt color={c.soft}>{t(mode === 'block' ? 'blockBody' : 'unmatchBody')}</Txt>
        <Button kind="danger" busy={busy} label={t(mode)} onPress={() => void go(() => (mode === 'block' ? api('POST', '/blocks', { userId }) : api('DELETE', `/matches/${userId}`)))} />
      </>}
      {mode === 'report' && <>
        <View style={{ gap: 4 }}><Txt kind="title">{t('reportTitle')}</Txt><Txt color={c.soft}>{t('reportNote')}</Txt></View>
        <Chips label={t('report')} options={REPORT_REASONS} value={reason} onChange={setReason} />
        <Field label={t('reportDetails')} value={details} onChangeText={setDetails} multiline maxLength={LIMITS.reportDetails} />
        <Button label={t('reportSend')} busy={busy} disabled={!reason.length} onPress={() => void go(() => api('POST', '/reports', { userId, reason: reason[0], details }))} />
      </>}
      <Button kind="plain" label={t('cancel')} onPress={close} />
    </Sheet>
  );
}
