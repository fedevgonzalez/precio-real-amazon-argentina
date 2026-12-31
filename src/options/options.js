import { esteAnio, loadSettings, saveSettings } from '../core/settings.js';
import { buildDetails } from './details.js';

const storage = {
  get: async (k) => (await chrome.storage.sync.get(k))[k],
  set: (k, v) => chrome.storage.sync.set({ [k]: v }),
};
const $ = (id) => document.getElementById(id);

let anio; // el de los envíos que se ven: la ventana puede quedar abierta al cambiar el año
function mostrar(s) {
  anio = s.anio;
  $('enviosUsados').value = s.enviosUsados;
  $('unidades').value = s.unidades;
  $('ivaReducido').checked = s.ivaReducido;
}
mostrar(await loadSettings(storage));

// Guardado automático: cada cambio se sanea, se guarda y se refleja sin botón.
let aviso;
async function guardar({ target }) {
  if (target.id === 'enviosUsados') anio = esteAnio(); // son del año en que se cargan, aunque el guardado termine en el siguiente
  const saved = await saveSettings(storage, {
    enviosUsados: $('enviosUsados').value,
    unidades: $('unidades').value,
    ivaReducido: $('ivaReducido').checked,
    anio,
  });
  mostrar(saved);
  $('estado').textContent = 'Guardado';
  clearTimeout(aviso);
  aviso = setTimeout(() => { $('estado').textContent = ''; }, 1600);
}
for (const id of ['enviosUsados', 'unidades', 'ivaReducido']) $(id).addEventListener('change', guardar);

// Detalle del producto abierto: se lo pedimos al content script de la pestaña activa.
const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
async function loadDetails() {
  try {
    return await chrome.tabs.sendMessage(tab.id, { type: 'GET_DETAILS' });
  } catch {
    return null; // otra pestaña, sin content script o sin cálculo
  }
}
const pintar = (details) => $('detalle').replaceChildren(buildDetails(document, details));
// Al cambiar un ajuste, esa misma pestaña recalcula y manda el detalle nuevo.
chrome.runtime.onMessage.addListener((msg, sender) => {
  if (msg?.type === 'DETAILS' && tab && sender.tab?.id === tab.id) pintar(msg.details);
});
pintar(await loadDetails());
