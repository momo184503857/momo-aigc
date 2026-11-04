// Electron calls channels directly in both storage modes. Web account preference is untouched.
export * from '../../src/services/generationCallModeState'
import { clearGenerationPrefs as reset } from '../../src/services/generationCallModeState'
export function isServerRelayMode() { return false }
export function setGenerationPrefs() { reset() }
