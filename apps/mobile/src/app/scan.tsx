import { normalizeBarcode } from '@freshhome/shared';
import { router } from 'expo-router';
import { createElement, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Platform, Pressable, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { BarcodeEntry } from '@/components/nutrition/BarcodeEntry';
import { AppText, Card, Icon, InlineAlert } from '@/components/ui';
import { haptic } from '@/lib/haptics';
import { useTheme } from '@/theme/theme';

type State = 'starting' | 'scanning' | 'unsupported' | 'denied' | 'error';

interface Detector {
  detect: (source: HTMLVideoElement) => Promise<Array<{ rawValue: string }>>;
}

/**
 * Camera barcode scanning with the browser's built-in BarcodeDetector (Chrome/Edge
 * on Android, desktop Chrome on supported systems). The video never leaves the
 * device; only the decoded number is used. Elsewhere, typing the number works.
 */
export default function Scan() {
  const { t } = useTranslation();
  const { colors, space, radius } = useTheme();
  const insets = useSafeAreaInsets();
  const video = useRef<HTMLVideoElement | null>(null);
  const [state, setState] = useState<State>('starting');

  useEffect(() => {
    if (Platform.OS !== 'web') return setState('unsupported');
    const Ctor = (globalThis as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
    if (!Ctor || !navigator.mediaDevices?.getUserMedia) return setState('unsupported');
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let done = false;
    const detector = new Ctor({ formats: ['ean_13', 'ean_8', 'upc_a', 'upc_e'] });
    const stop = () => {
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((tr) => tr.stop());
    };
    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .then(async (s) => {
        stream = s;
        if (!video.current) return;
        video.current.srcObject = s;
        await video.current.play().catch(() => undefined);
        setState('scanning');
        timer = setInterval(async () => {
          if (done || !video.current || video.current.readyState < 2) return;
          try {
            const found = await detector.detect(video.current);
            // Only a check-digit-valid code counts: a misread never becomes another product.
            const code = found.map((f) => normalizeBarcode(f.rawValue)).find((c): c is string => !!c);
            if (code && !done) {
              done = true;
              haptic.success();
              stop();
              router.replace(`/product/${code}` as never);
            }
          } catch {
            /* keep trying */
          }
        }, 250);
      })
      .catch((e: { name?: string }) => setState(e?.name === 'NotAllowedError' || e?.name === 'SecurityError' ? 'denied' : 'error'));
    return stop;
  }, []);

  const close = () => (router.canGoBack() ? router.back() : router.replace('/nutrition' as never));

  return (
    <View style={{ flex: 1, backgroundColor: '#000' }}>
      {Platform.OS === 'web' && (state === 'starting' || state === 'scanning')
        ? createElement('video', { ref: video, playsInline: true, muted: true, autoPlay: true, style: { position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' } })
        : null}
      <View style={{ paddingTop: insets.top + space.sm, paddingHorizontal: space.lg, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
        <AppText variant="headline" style={{ color: '#fff' }}>
          {t('nutrition.scanner.title')}
        </AppText>
        <Pressable accessibilityRole="button" accessibilityLabel={t('nutrition.scanner.close')} onPress={close} hitSlop={8} style={{ minHeight: 44, minWidth: 44, alignItems: 'center', justifyContent: 'center' }}>
          <AppText variant="subheadStrong" style={{ color: '#fff' }}>
            {t('nutrition.scanner.close')}
          </AppText>
        </Pressable>
      </View>

      {state === 'starting' || state === 'scanning' ? (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center' }} pointerEvents="none">
          <View style={{ width: '78%', maxWidth: 360, aspectRatio: 1.6, borderWidth: 3, borderColor: '#fff', borderRadius: radius.lg, opacity: 0.9 }} />
          <AppText variant="subhead" style={{ color: '#fff', marginTop: space.lg, textAlign: 'center' }} accessibilityLiveRegion="polite">
            {state === 'starting' ? t('nutrition.scanner.starting') : t('nutrition.scanner.hint')}
          </AppText>
        </View>
      ) : (
        <View style={{ flex: 1, justifyContent: 'center', padding: space.lg, backgroundColor: colors.background }}>
          <Card>
            <View style={{ gap: space.lg }}>
              <View style={{ flexDirection: 'row', gap: space.md, alignItems: 'center' }}>
                <Icon name="barcode" size={24} color={colors.brand} />
                <AppText variant="headline">{t('nutrition.scanTitle')}</AppText>
              </View>
              <InlineAlert tone="info" message={t(`nutrition.scanner.${state}`)} />
              <BarcodeEntry autoFocus showScan={false} />
            </View>
          </Card>
        </View>
      )}
    </View>
  );
}
