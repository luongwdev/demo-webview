import React, { ReactNode, useState } from 'react';
import { ActivityIndicator, StyleProp, StyleSheet, Text, TextInput, TextStyle, TouchableOpacity, View, ViewStyle } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import { colors, fonts, radius, Tone, toneColors } from '../theme';

export function Card({ children, style }: { children: ReactNode; style?: StyleProp<ViewStyle> }) {
  return <View style={[styles.card, style]}>{children}</View>;
}

export function SectionLabel({ children }: { children: ReactNode }) {
  return <Text style={styles.sectionLabel}>{children}</Text>;
}

export function Pill({ label, tone = 'neutral' }: { label: string; tone?: Tone }) {
  const c = toneColors(tone);
  return (
    <View style={[styles.pill, { backgroundColor: c.bg }]}>
      <Text style={[styles.pillText, { color: c.fg }]}>{label}</Text>
    </View>
  );
}

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';

export function Button({
  label,
  onPress,
  variant = 'secondary',
  disabled,
  loading,
  style,
  compact,
}: {
  label: string;
  onPress: () => void;
  variant?: ButtonVariant;
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  compact?: boolean;
}) {
  const v = buttonVariants[variant];
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.75}
      style={[styles.button, compact && styles.buttonCompact, v.box, (disabled || loading) && styles.buttonDisabled, style]}
    >
      {loading ? <ActivityIndicator color={v.text.color} size="small" /> : <Text style={[styles.buttonText, compact && styles.buttonTextCompact, v.text]}>{label}</Text>}
    </TouchableOpacity>
  );
}

const buttonVariants: Record<ButtonVariant, { box: ViewStyle; text: TextStyle }> = {
  primary: { box: { backgroundColor: colors.primary, borderColor: colors.primary }, text: { color: colors.onPrimary } },
  secondary: { box: { backgroundColor: colors.primarySoft, borderColor: colors.primarySoft }, text: { color: colors.primaryText } },
  ghost: { box: { backgroundColor: 'transparent', borderColor: colors.line }, text: { color: colors.text } },
  danger: { box: { backgroundColor: colors.dangerSoft, borderColor: colors.dangerSoft }, text: { color: colors.danger } },
};

export function Field(props: {
  label: string;
  value: string;
  onChangeText: (v: string) => void;
  autoCapitalize?: 'none' | 'sentences' | 'words' | 'characters';
  keyboardType?: 'default' | 'number-pad' | 'phone-pad' | 'email-address';
  secureTextEntry?: boolean;
  editable?: boolean;
  required?: boolean;
  placeholder?: string;
}) {
  const [focused, setFocused] = useState(false);
  return (
    <View style={styles.fieldWrap}>
      <Text style={styles.fieldLabel}>
        {props.label}
        {props.required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      <TextInput
        style={[styles.input, focused && styles.inputFocused, props.editable === false && styles.inputLocked]}
        value={props.value}
        onChangeText={props.onChangeText}
        autoCapitalize={props.autoCapitalize ?? 'none'}
        keyboardType={props.keyboardType ?? 'default'}
        secureTextEntry={props.secureTextEntry}
        editable={props.editable}
        placeholder={props.placeholder}
        placeholderTextColor={colors.muted}
        onFocus={() => setFocused(true)}
        onBlur={() => setFocused(false)}
      />
    </View>
  );
}

export function CopyableValue({ label, value, maxLines }: { label: string; value: string; maxLines?: number }) {
  const [copied, setCopied] = useState(false);
  async function handleCopy() {
    await Clipboard.setStringAsync(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  }
  return (
    <View style={styles.copyRow}>
      <View style={styles.copyHead}>
        <Text style={styles.copyLabel}>{label}</Text>
        <TouchableOpacity onPress={handleCopy} hitSlop={8}>
          <Text style={styles.copyAction}>{copied ? 'Đã copy' : 'Copy'}</Text>
        </TouchableOpacity>
      </View>
      <Text style={styles.mono} numberOfLines={maxLines ?? 3} selectable>
        {value}
      </Text>
    </View>
  );
}

export function Segmented<T extends string>({ options, value, onChange }: { options: { value: T; label: string }[]; value: T; onChange: (v: T) => void }) {
  return (
    <View style={styles.segment}>
      {options.map((o) => (
        <TouchableOpacity key={o.value} onPress={() => onChange(o.value)} style={[styles.segmentItem, o.value === value && styles.segmentItemOn]}>
          <Text style={[styles.segmentText, o.value === value && styles.segmentTextOn]}>{o.label}</Text>
        </TouchableOpacity>
      ))}
    </View>
  );
}

export const text = StyleSheet.create({
  title: { fontFamily: fonts.bold, fontSize: 22, color: colors.text },
  h2: { fontFamily: fonts.semibold, fontSize: 16, color: colors.text },
  body: { fontFamily: fonts.regular, fontSize: 14, color: colors.text, lineHeight: 20 },
  muted: { fontFamily: fonts.regular, fontSize: 13, color: colors.muted, lineHeight: 18 },
  small: { fontFamily: fonts.regular, fontSize: 12, color: colors.muted },
});

const styles = StyleSheet.create({
  card: {
    backgroundColor: colors.surface,
    borderRadius: radius.lg,
    borderWidth: 1,
    borderColor: colors.line,
    padding: 16,
    gap: 10,
  },
  sectionLabel: {
    fontFamily: fonts.semibold,
    fontSize: 12,
    letterSpacing: 0.8,
    textTransform: 'uppercase',
    color: colors.muted,
    marginTop: 8,
  },
  pill: { borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 3, alignSelf: 'flex-start' },
  pillText: { fontFamily: fonts.semibold, fontSize: 11 },
  button: {
    borderRadius: radius.md,
    borderWidth: 1,
    paddingVertical: 13,
    paddingHorizontal: 16,
    alignItems: 'center',
    justifyContent: 'center',
  },
  buttonCompact: { paddingVertical: 7, paddingHorizontal: 12, borderRadius: radius.sm },
  buttonDisabled: { opacity: 0.45 },
  buttonText: { fontFamily: fonts.semibold, fontSize: 15 },
  buttonTextCompact: { fontSize: 13 },
  fieldWrap: { gap: 6 },
  fieldLabel: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted },
  input: {
    fontFamily: fonts.regular,
    fontSize: 15,
    color: colors.text,
    backgroundColor: colors.surfaceAlt,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.surfaceAlt,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  inputFocused: { borderColor: colors.primary, backgroundColor: colors.surface },
  inputLocked: { color: colors.muted },
  copyRow: { gap: 4, paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.line },
  copyHead: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  copyLabel: { fontFamily: fonts.medium, fontSize: 12, color: colors.muted },
  copyAction: { fontFamily: fonts.semibold, fontSize: 12, color: colors.primary },
  mono: { fontFamily: fonts.mono, fontSize: 12, color: colors.text },
  segment: { flexDirection: 'row', backgroundColor: colors.surfaceAlt, borderRadius: radius.pill, padding: 3 },
  segmentItem: { paddingVertical: 6, paddingHorizontal: 14, borderRadius: radius.pill },
  segmentItemOn: { backgroundColor: colors.surface, shadowColor: '#6b5fb5', shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 }, elevation: 1 },
  segmentText: { fontFamily: fonts.medium, fontSize: 13, color: colors.muted },
  segmentTextOn: { color: colors.primaryText, fontFamily: fonts.semibold },
});
