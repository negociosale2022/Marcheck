// Proveedor de DEMOSTRACIÓN (MARCHECK_DEMO=1): datos ficticios para probar la interfaz. Prohibido en producción.
import { demoBatch } from '../../demo.js';
import { Budget } from '../resilience.js';
export const demoProvider = () => ({
  id: 'demo', label: 'DEMOSTRACIÓN (datos ficticios)', kinds: ['marine', 'weather'], batchMax: 50,
  budget: new Budget({}), rate: { perSecond: 100, concurrency: 8 }, supports: () => true, cost: (k, p) => p.length,
  fetch: (kind, pts) => demoBatch(kind, pts),
});
