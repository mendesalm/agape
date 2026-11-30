export type DeviceProfile = 'KIOSK_TABLET' | 'STANDALONE_MOBILE';

export interface RuntimeConfig {
  profile: DeviceProfile;
  isLandscapeTablet: boolean;
  mockPayment: boolean;
  mockPrinter: boolean;
  mockCameraScanner: boolean;
}

/**
 * Detecta o perfil de execução do dispositivo (Totem Tablet Paisagem vs Celular Standalone Retrato)
 * e lê flags de mock de ambiente para testes em navegador.
 */
export function detectarPerfilDispositivo(): DeviceProfile {
  if (typeof window === 'undefined') return 'STANDALONE_MOBILE';

  const params = new URLSearchParams(window.location.search);
  const queryProfile = params.get('profile')?.toUpperCase();
  if (queryProfile === 'KIOSK' || queryProfile === 'KIOSK_TABLET') return 'KIOSK_TABLET';
  if (queryProfile === 'MOBILE' || queryProfile === 'STANDALONE_MOBILE') return 'STANDALONE_MOBILE';

  const saved = localStorage.getItem('@Taverna:device_profile')?.toUpperCase();
  if (saved === 'KIOSK_TABLET' || saved === 'STANDALONE_MOBILE') {
    return saved as DeviceProfile;
  }

  const menorLado = Math.min(window.innerWidth, window.innerHeight);
  const isLandscape = window.innerWidth > window.innerHeight;
  if (menorLado >= 600 && isLandscape) {
    return 'KIOSK_TABLET';
  }
  return 'STANDALONE_MOBILE';
}

export function getRuntimeConfig(): RuntimeConfig {
  const profile = detectarPerfilDispositivo();
  const isLandscapeTablet =
    typeof window !== 'undefined' && window.innerWidth >= 768 && window.innerWidth > window.innerHeight;

  return {
    profile,
    isLandscapeTablet,
    mockPayment: import.meta.env.VITE_MOCK_PAYMENT !== 'false',
    mockPrinter: import.meta.env.VITE_MOCK_PRINTER !== 'false',
    mockCameraScanner: import.meta.env.VITE_MOCK_CAMERA_SCANNER !== 'false',
  };
}
