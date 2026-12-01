import { Platform } from 'react-native';

export const colors = {
  bg: '#F7F5FB',
  surface: '#FFFFFF',
  surfaceAlt: '#F2EFF9',
  line: '#E6E1F0',
  text: '#2E2A3B',
  muted: '#7A7490',
  primary: '#7366C9',
  primarySoft: '#E9E5FA',
  primaryText: '#4B3FA0',
  success: '#3E9C70',
  successSoft: '#E1F4EA',
  warn: '#C27A2C',
  warnSoft: '#FDEEDC',
  danger: '#C9536A',
  dangerSoft: '#FBE4E9',
  info: '#4C8CC4',
  infoSoft: '#E2EEF9',
  onPrimary: '#FFFFFF',
};

export const fonts = {
  regular: 'BeVietnamPro_400Regular',
  medium: 'BeVietnamPro_500Medium',
  semibold: 'BeVietnamPro_600SemiBold',
  bold: 'BeVietnamPro_700Bold',
  mono: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
};

export const radius = { sm: 8, md: 12, lg: 16, pill: 999 };

export type Tone = 'primary' | 'success' | 'warn' | 'danger' | 'info' | 'neutral';

export function toneColors(tone: Tone): { fg: string; bg: string } {
  switch (tone) {
    case 'primary':
      return { fg: colors.primaryText, bg: colors.primarySoft };
    case 'success':
      return { fg: colors.success, bg: colors.successSoft };
    case 'warn':
      return { fg: colors.warn, bg: colors.warnSoft };
    case 'danger':
      return { fg: colors.danger, bg: colors.dangerSoft };
    case 'info':
      return { fg: colors.info, bg: colors.infoSoft };
    default:
      return { fg: colors.muted, bg: colors.surfaceAlt };
  }
}
