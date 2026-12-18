// v0.5 — Tutorial interactivo: oscurece toda la pantalla y deja un recuadro resaltado (con borde brillante) sobre
// el elemento que se explica, con una tarjeta "Paso N de M", Atrás / Siguiente / Saltar.
// Las pantallas sólo "marcan" sus elementos: const t = useTutorialTarget('dash.zarpe'); <View {...t}>…</View>
// La geometría (recuadro, rectángulos oscuros, posición de la tarjeta) está en src/tutorialLogic.js (con pruebas).
import React, { createContext, forwardRef, useCallback, useContext, useEffect, useImperativeHandle, useMemo, useRef, useState } from 'react';
import { Animated, BackHandler, Easing, Pressable, StyleSheet, Text, View } from 'react-native';
import { colors, shadow } from '../theme';
import { TUTORIAL_STEPS, arrowLeft, dimRects, holeRect, resolveStepTarget, tooltipPosition, visibleFraction } from '../tutorialLogic';

const Ctx = createContext(null);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const ARROW = 18;

function measure(node) {
  return new Promise((resolve) => {
    if (!node || typeof node.measureInWindow !== 'function') return resolve(null);
    const timer = setTimeout(() => resolve(null), 800);
    try {
      node.measureInWindow((x, y, width, height) => {
        clearTimeout(timer);
        resolve({ x, y, width, height });
      });
    } catch {
      clearTimeout(timer);
      resolve(null);
    }
  });
}

// Marca un elemento para el tutorial. opts.onShow(): se llama antes de medirlo (p. ej. para desplazar un ScrollView).
export function useTutorialTarget(id, opts) {
  const ctx = useContext(Ctx);
  const ref = useRef(null);
  const optsRef = useRef(opts);
  optsRef.current = opts;
  const register = ctx && ctx.register;
  useEffect(() => {
    if (!register) return undefined;
    return register(id, { ref, onShow: () => optsRef.current && optsRef.current.onShow && optsRef.current.onShow() });
  }, [register, id]);
  return useMemo(() => ({ ref, collapsable: false }), []);
}

export const useTutorial = () => useContext(Ctx);

function Glow({ hole }) {
  const pulse = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, { toValue: 1, duration: 900, easing: Easing.out(Easing.quad), useNativeDriver: true }),
        Animated.timing(pulse, { toValue: 0, duration: 900, easing: Easing.in(Easing.quad), useNativeDriver: true }),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [pulse]);
  const scale = pulse.interpolate({ inputRange: [0, 1], outputRange: [1, 1.06] });
  const opacity = pulse.interpolate({ inputRange: [0, 1], outputRange: [0.9, 0.35] });
  return (
    <>
      <Animated.View
        pointerEvents="none"
        style={[styles.glowOuter, { left: hole.x - 6, top: hole.y - 6, width: hole.width + 12, height: hole.height + 12, opacity, transform: [{ scale }] }]}
      />
      <View pointerEvents="none" style={[styles.glow, { left: hole.x, top: hole.y, width: hole.width, height: hole.height }]} />
    </>
  );
}

function Overlay({ step, index, total, hole, screen, ready, onNext, onBack, onSkip, insets }) {
  const [cardH, setCardH] = useState(220);
  const pos = tooltipPosition(hole, cardH, screen, 16, insets);
  const cardLeft = 14;
  const cardWidth = Math.max(200, screen.width - 28);
  const aLeft = arrowLeft(hole, cardLeft, cardWidth, ARROW);
  const last = index === total - 1;
  const fade = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    fade.setValue(0);
    if (ready) Animated.timing(fade, { toValue: 1, duration: 220, useNativeDriver: true }).start();
  }, [ready, index, fade]);

  return (
    <View style={StyleSheet.absoluteFill} accessibilityViewIsModal>
      {dimRects(hole, screen).map((r, i) => (
        <View key={i} style={[styles.dim, { left: r.x, top: r.y, width: r.width, height: r.height }]} />
      ))}
      {/* El recuadro también bloquea toques: el tutorial sólo explica, no ejecuta acciones */}
      {hole ? <View style={{ position: 'absolute', left: hole.x, top: hole.y, width: hole.width, height: hole.height }} /> : null}
      {hole && ready ? <Glow hole={hole} /> : null}
      <Animated.View
        onLayout={(e) => setCardH(Math.round(e.nativeEvent.layout.height))}
        style={[styles.card, { top: pos.top, left: cardLeft, width: cardWidth, opacity: ready ? fade : 0 }]}
      >
        {aLeft !== null && pos.placement === 'below' ? <View style={[styles.arrow, styles.arrowUp, { left: aLeft }]} /> : null}
        {aLeft !== null && pos.placement === 'above' ? <View style={[styles.arrow, styles.arrowDown, { left: aLeft }]} /> : null}
        <View style={styles.cardHead}>
          <Text style={styles.counter}>
            Paso {index + 1} de {total}
          </Text>
          <Pressable onPress={onSkip} hitSlop={10} style={styles.skip} accessibilityRole="button" accessibilityLabel="Saltar tutorial">
            <Text style={styles.skipText}>Saltar</Text>
          </Pressable>
        </View>
        <Text style={styles.title}>{step.title}</Text>
        <Text style={styles.text}>{step.text}</Text>
        {!hole && step.targets && step.targets.length && step.screen === 'trip' ? (
          <Text style={styles.hint}>Lo verás en la pantalla del zarpe cuando salgas al mar.</Text>
        ) : null}
        <View style={styles.dots}>
          {Array.from({ length: total }).map((_, i) => (
            <View key={i} style={[styles.dot, i === index && styles.dotOn]} />
          ))}
        </View>
        <View style={styles.btns}>
          <Pressable
            onPress={onBack}
            disabled={index === 0}
            style={({ pressed }) => [styles.btn, styles.btnBack, index === 0 && styles.btnDisabled, pressed && { opacity: 0.8 }]}
            accessibilityRole="button"
          >
            <Text style={styles.btnBackText}>‹ Atrás</Text>
          </Pressable>
          <Pressable onPress={onNext} style={({ pressed }) => [styles.btn, styles.btnNext, pressed && { opacity: 0.85 }]} accessibilityRole="button">
            <Text style={styles.btnNextText}>{last ? '¡Entendido!' : 'Siguiente ›'}</Text>
          </Pressable>
        </View>
      </Animated.View>
    </View>
  );
}

// Props: onStepScreen(step) — la app cambia de pantalla si el paso lo pide; onFinish() — al terminar o saltar.
const TutorialProvider = forwardRef(function TutorialProvider({ children, onStepScreen, onFinish, insets }, ref) {
  const targets = useRef(new Map());
  const rootRef = useRef(null);
  const [active, setActive] = useState(false);
  const [index, setIndex] = useState(0);
  const [hole, setHole] = useState(null);
  const [ready, setReady] = useState(false);
  const [screen, setScreen] = useState({ width: 360, height: 720 });
  const steps = TUTORIAL_STEPS;
  const cbs = useRef({});
  cbs.current = { onStepScreen, onFinish };

  const register = useCallback((id, entry) => {
    targets.current.set(id, entry);
    return () => {
      if (targets.current.get(id) === entry) targets.current.delete(id);
    };
  }, []);

  const stop = useCallback(() => {
    setActive(false);
    setHole(null);
    if (cbs.current.onFinish) cbs.current.onFinish();
  }, []);

  const start = useCallback(() => {
    setIndex(0);
    setHole(null);
    setReady(false);
    setActive(true);
  }, []);

  useImperativeHandle(ref, () => ({ start, stop, isActive: () => active }), [start, stop, active]);

  useEffect(() => {
    if (!active) return undefined;
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      stop();
      return true;
    });
    return () => sub.remove();
  }, [active, stop]);

  useEffect(() => {
    if (!active) return undefined;
    let cancelled = false;
    const step = steps[index];
    setReady(false);
    if (cbs.current.onStepScreen) cbs.current.onStepScreen(step);
    (async () => {
      await wait(550);
      if (cancelled) return;
      const root = await measure(rootRef.current);
      const scr = root && root.width > 0 ? { width: root.width, height: root.height } : screen;
      const id = resolveStepTarget(step, new Set(targets.current.keys()));
      let h = null;
      if (id) {
        const entry = targets.current.get(id);
        if (entry && entry.onShow) {
          entry.onShow();
          await wait(450);
        }
        const r = entry ? await measure(entry.ref.current) : null;
        if (r && root) {
          const rel = { x: r.x - root.x, y: r.y - root.y, width: r.width, height: r.height };
          if (visibleFraction(rel, scr) > 0.3) h = holeRect(rel, scr, 8);
        }
      }
      if (cancelled) return;
      setScreen(scr);
      setHole(h);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, index]);

  const value = useMemo(() => ({ register, start, stop, active }), [register, start, stop, active]);

  return (
    <Ctx.Provider value={value}>
      <View ref={rootRef} collapsable={false} style={styles.root}>
        {children}
        {active ? (
          <Overlay
            step={steps[index]}
            index={index}
            total={steps.length}
            hole={hole}
            screen={screen}
            ready={ready}
            insets={insets}
            onBack={() => setIndex((i) => Math.max(0, i - 1))}
            onNext={() => (index >= steps.length - 1 ? stop() : setIndex((i) => i + 1))}
            onSkip={stop}
          />
        ) : null}
      </View>
    </Ctx.Provider>
  );
});

export default TutorialProvider;

const styles = StyleSheet.create({
  root: { flex: 1 },
  dim: { position: 'absolute', backgroundColor: 'rgba(3,10,22,0.8)' },
  glow: { position: 'absolute', borderRadius: 14, borderWidth: 3, borderColor: colors.orange },
  glowOuter: { position: 'absolute', borderRadius: 18, borderWidth: 4, borderColor: '#FFD08A' },
  card: { position: 'absolute', backgroundColor: colors.white, borderRadius: 18, padding: 16, ...shadow, elevation: 12 },
  arrow: { position: 'absolute', width: ARROW, height: ARROW, backgroundColor: colors.white, transform: [{ rotate: '45deg' }] },
  arrowUp: { top: -ARROW / 2 },
  arrowDown: { bottom: -ARROW / 2 },
  cardHead: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  counter: { flex: 1, fontSize: 14, fontWeight: '900', color: colors.sea, textTransform: 'uppercase', letterSpacing: 0.5 },
  skip: { minHeight: 40, paddingHorizontal: 12, justifyContent: 'center' },
  skipText: { fontSize: 16, fontWeight: '900', color: colors.textSoft, textDecorationLine: 'underline' },
  title: { fontSize: 22, fontWeight: '900', color: colors.navy, marginBottom: 6 },
  text: { fontSize: 17, lineHeight: 24, color: colors.text, fontWeight: '600' },
  hint: { fontSize: 15, color: colors.sea, fontWeight: '800', marginTop: 8 },
  dots: { flexDirection: 'row', flexWrap: 'wrap', marginTop: 12, gap: 5 },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: '#C9D6E3' },
  dotOn: { backgroundColor: colors.orange, width: 20 },
  btns: { flexDirection: 'row', marginTop: 14, gap: 10 },
  btn: { flex: 1, minHeight: 56, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  btnBack: { backgroundColor: colors.white, borderWidth: 2, borderColor: colors.navy },
  btnBackText: { fontSize: 18, fontWeight: '900', color: colors.navy },
  btnDisabled: { opacity: 0.35 },
  btnNext: { backgroundColor: colors.orange },
  btnNextText: { fontSize: 18, fontWeight: '900', color: colors.navy },
});
