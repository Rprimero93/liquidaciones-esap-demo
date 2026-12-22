/**
 * Campo de moneda — dsMoney() (Fase 34). Llevado al Core desde
 * Liquidaciones_ESAP_v2 (Fase 8): moneyInput/moneyText (js/format.js),
 * mountMoney (views/contrato.js) y parseValue (js/store.js).
 *
 * Realce sobre un <input class="ds-field"> normal, no un componente
 * (decisión D2 de la reapertura 2026-12-21): el campo sigue siendo un
 * campo de formulario nativo (se envía con su name, valida con required,
 * toma el estado de error de field.css). Sin CSS propio: se ve como .ds-field.
 *
 * Límite (decisión D5): moneda fija en pesos colombianos — «$ », punto para
 * miles y millones, coma decimal y hasta 2 decimales. Otra moneda o formato
 * regional no está soportado.
 *
 * Uso:
 *   import { dsMoney, moneyText, parseMoney } from './components/field/money.js';
 *   <input class="ds-field" name="valor" value="${moneyText(25000000)}">
 *   const undo = dsMoney(input);       // formatea al escribir y pegar
 *   parseMoney(input.value);           // → 25000000 (0 si vacío, null si inválido)
 *   undo();                            // quita el realce
 *   isMoneyField(input);               // → true mientras tiene el realce (Fase 36)
 *
 * El valor inicial se escribe con moneyText(numero): dsMoney no reformatea
 * lo que el campo ya trae.
 */

/** Agrupa una cadena de dígitos de a tres con punto (miles y millones): '25000000' → '25.000.000'. */
const groupDigits = (digits) => digits.replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/**
 * Texto del campo al escribir: deja solo dígitos y una coma decimal con hasta 2 cifras,
 * ignora letras, símbolos y los puntos (así pegar «25.000.000» o «25000000» da lo mismo) y
 * devuelve el texto con «$ » y separadores, más la posición del cursor equivalente a `caret`
 * en el texto original (cuenta las cifras y la coma que quedaban antes del cursor).
 */
export function moneyInput(raw, caret = String(raw ?? '').length) {
  const chars = [...String(raw ?? '')];
  let int = '';
  let dec = '';
  let comma = false;
  let before = 0; // cifras y coma conservadas antes del cursor
  chars.forEach((ch, i) => {
    let kept = false;
    if (ch >= '0' && ch <= '9') {
      if (!comma) { int += ch; kept = true; } else if (dec.length < 2) { dec += ch; kept = true; }
    } else if (ch === ',' && !comma) { comma = true; kept = true; }
    if (kept && i < caret) before += 1;
  });
  if (!int && !comma) return { text: '', caret: 0 };
  // Ceros a la izquierda fuera (están al principio: si el cursor iba después, retrocede lo mismo)
  const trimmed = int.replace(/^0+(?=\d)/, '');
  before -= Math.min(before, int.length - trimmed.length);
  int = trimmed;
  if (!int) { int = '0'; if (before > 0 || comma) before += 1; } // «,5» → «$ 0,5»
  const text = `$ ${groupDigits(int)}${comma ? `,${dec}` : ''}`;
  let pos = 2;
  for (let seen = 0; pos < text.length && seen < before; pos += 1) {
    if (text[pos] !== '.') seen += 1;
  }
  return { text, caret: pos };
}

/** Número con el formato del campo: 25000000.5 → '$ 25.000.000,5'. 0 o vacío → ''. */
export function moneyText(value) {
  if (typeof value !== 'number' || !(value > 0)) return '';
  const [int, dec] = String(Math.round(value * 100) / 100).split('.');
  return `$ ${groupDigits(int)}${dec ? `,${dec}` : ''}`;
}

/** Texto del campo → número: '$ 25.000.000,5' → 25000000.5; vacío → 0; inválido → null. */
export function parseMoney(text) {
  const raw = String(text ?? '').replace(/[$\s.]/g, '');
  if (!raw) return 0;
  const m = /^(\d+)(?:,(\d{0,2}))?$/.exec(raw);
  return m ? Number(`${m[1]}.${m[2] || '0'}`) : null;
}

// Campos ya realzados → función que quita el realce (evita formatear dos veces)
const mounted = new WeakMap();

/**
 * Realza un <input>: se formatea al escribir o pegar sin que el cursor salte al final.
 * Retroceso justo después de un punto borra la cifra anterior y Suprimir justo antes la
 * siguiente (el punto solo lo pone el formato); el «$ » no se borra. Pone
 * inputmode="decimal" si el campo no lo trae (teclado numérico en el celular).
 * Devuelve una función que deja el campo como estaba. Llamarlo de nuevo sobre el mismo
 * campo devuelve la misma función, sin sumar otro realce.
 */
export function dsMoney(input) {
  if (mounted.has(input)) return mounted.get(input);

  const onKeydown = (e) => {
    const { selectionStart: a, selectionEnd: b, value } = input;
    if (a !== b) return;
    if (e.key === 'Backspace' && a <= 2 && value.startsWith('$ ')) e.preventDefault(); // el «$ » no se borra
    else if (e.key === 'Backspace' && value[a - 1] === '.') input.setSelectionRange(a - 1, a - 1);
    else if (e.key === 'Delete' && value[a] === '.') input.setSelectionRange(a + 1, a + 1);
  };
  const onInput = () => {
    const { text, caret } = moneyInput(input.value, input.selectionStart ?? input.value.length);
    if (text === input.value) return;
    input.value = text;
    if (input.ownerDocument.activeElement === input) input.setSelectionRange(caret, caret);
  };

  const addedInputmode = !input.hasAttribute('inputmode');
  if (addedInputmode) input.setAttribute('inputmode', 'decimal');
  input.addEventListener('keydown', onKeydown);
  input.addEventListener('input', onInput);

  const undo = () => {
    input.removeEventListener('keydown', onKeydown);
    input.removeEventListener('input', onInput);
    if (addedInputmode) input.removeAttribute('inputmode');
    mounted.delete(input);
  };
  mounted.set(input, undo);
  return undo;
}

/**
 * Fase 36 (D2): true si el campo tiene el realce de dsMoney(). Solo informa, no cambia nada.
 * La usa dsRequired() (required.js) para que $ 0 cuente como vacío en un campo obligatorio.
 */
export function isMoneyField(input) {
  return mounted.has(input);
}
