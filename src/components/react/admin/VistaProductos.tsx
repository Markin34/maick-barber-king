/**
 * Productos: el dueño anota lo que vende en el local (ceras, minoxidil…).
 * Los productos son los de la tienda, sin precio: se escribe el monto que se cobró.
 * Lo vendido se suma al estimado de Hoy y al Resumen.
 */
import { AnimatePresence, m } from 'motion/react';
import { useId, useMemo, useState, type ComponentProps, type ReactNode } from 'react';
import { MONTO_MAXIMO_VENTA, horaActual, leerMonto, ventasEntre } from '../../../lib/admin';
import { fechaLarga, formatoBs, hora12 } from '../../../lib/formato';
import { ahoraEn } from '../../../lib/tiempo';
import { TOQUE } from '../comun/animaciones';
import { usePanel } from './contexto';

const CAMPO =
  'bg-panel border-borde focus:border-laton min-h-12 rounded-xl border px-3 text-base outline-none';

/** Valor del botón "Otro producto" (no choca con ningún nombre de producto). */
const OTRO = '__otro__';
const CANTIDAD_MAXIMA = 50;

export function VistaProductos() {
  const { zona, productos, datos, avisar } = usePanel();
  const hoy = ahoraEn(zona).fecha;
  const ids = { detalle: useId(), monto: useId(), fecha: useId(), cantidad: useId() };

  const [producto, setProducto] = useState('');
  const [detalle, setDetalle] = useState('');
  const [cantidad, setCantidad] = useState(1);
  const [monto, setMonto] = useState('');
  const [fecha, setFecha] = useState(hoy);
  const [guardando, setGuardando] = useState(false);
  const [porQuitar, setPorQuitar] = useState<string>();

  const esOtro = producto === OTRO;
  const montoNum = leerMonto(monto, MONTO_MAXIMO_VENTA);

  const porCategoria = useMemo(() => {
    const grupos = new Map<string, string[]>();
    for (const p of productos)
      grupos.set(p.categoria, [...(grupos.get(p.categoria) ?? []), p.nombre]);
    return [...grupos];
  }, [productos]);

  const delDia = useMemo(
    () => ventasEntre(datos.ventas, fecha, fecha, zona).reverse(),
    [datos.ventas, fecha, zona],
  );
  const totalDia = delDia.reduce((s, v) => s + v.monto, 0);
  const unidades = delDia.reduce((s, v) => s + v.cantidad, 0);

  const guardar: ComponentProps<'form'>['onSubmit'] = async (e) => {
    e.preventDefault();
    const nombre = esOtro ? detalle.trim().replace(/\s+/g, ' ') : producto;
    if (!producto) return avisar('Elige el producto que se vendió.');
    if (nombre.length < 2) return avisar('Escribe qué producto se vendió.');
    if (montoNum === undefined)
      return avisar('Escribe el monto cobrado en Bs, solo números (por ejemplo 35).');
    setGuardando(true);
    try {
      // Si es de hoy, con la hora de ahora; si se anota tarde, al mediodía de ese día.
      const hora = fecha === hoy ? horaActual(zona) : '12:00';
      await datos.registrarVenta({ producto: nombre, cantidad, monto: montoNum, fecha, hora });
      avisar(
        `🧴 ${cantidad > 1 ? `${cantidad} × ` : ''}${nombre} · ${formatoBs(montoNum)} anotado`,
      );
      setProducto('');
      setDetalle('');
      setCantidad(1);
      setMonto('');
    } catch (err) {
      avisar((err as Error).message);
    } finally {
      setGuardando(false);
    }
  };

  return (
    <div className="flex flex-col gap-8">
      <div>
        <h2 className="font-display text-3xl">Vender producto</h2>
        <p className="text-gris text-sm">
          Anota lo que se vende en el local. Escribe el monto que cobraste; se suma al resumen.
        </p>
      </div>

      <form onSubmit={guardar} className="tarjeta flex flex-col gap-5 p-5">
        {porCategoria.map(([categoria, nombres]) => (
          <fieldset key={categoria} className="flex flex-col gap-2">
            <legend className="mb-2 text-sm font-semibold">{categoria}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {nombres.map((n) => (
                <BotonOpcion key={n} activo={producto === n} onClick={() => setProducto(n)}>
                  {n}
                </BotonOpcion>
              ))}
            </div>
          </fieldset>
        ))}
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          <BotonOpcion activo={esOtro} onClick={() => setProducto(OTRO)} punteado>
            ✚ Otro producto
          </BotonOpcion>
        </div>

        {esOtro && (
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.detalle} className="text-sm font-semibold">
              ¿Qué producto?
            </label>
            <input
              id={ids.detalle}
              type="text"
              maxLength={80}
              value={detalle}
              onChange={(e) => setDetalle(e.target.value)}
              placeholder="Shampoo, gel, peine…"
              required
              className={CAMPO}
            />
          </div>
        )}

        <div className="grid gap-4 sm:grid-cols-3">
          <div className="flex flex-col gap-2">
            <span id={ids.cantidad} className="text-sm font-semibold">
              Cantidad
            </span>
            <div
              role="group"
              aria-labelledby={ids.cantidad}
              className="border-borde flex min-h-12 items-center justify-between rounded-xl border"
            >
              <button
                type="button"
                aria-label="Uno menos"
                disabled={cantidad <= 1}
                onClick={() => setCantidad((c) => Math.max(1, c - 1))}
                className="h-12 w-12 text-xl font-semibold disabled:opacity-30"
              >
                −
              </button>
              <output aria-live="polite" className="text-lg font-semibold tabular-nums">
                {cantidad}
              </output>
              <button
                type="button"
                aria-label="Uno más"
                disabled={cantidad >= CANTIDAD_MAXIMA}
                onClick={() => setCantidad((c) => Math.min(CANTIDAD_MAXIMA, c + 1))}
                className="h-12 w-12 text-xl font-semibold disabled:opacity-30"
              >
                +
              </button>
            </div>
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.monto} className="text-sm font-semibold">
              Monto cobrado (Bs){cantidad > 1 && ' · total'}
            </label>
            <input
              id={ids.monto}
              type="text"
              inputMode="numeric"
              pattern="[0-9]*"
              maxLength={6}
              value={monto}
              onChange={(e) => setMonto(e.target.value.replace(/\D/g, ''))}
              placeholder="Ej.: 35"
              required
              className={`${CAMPO} tabular-nums`}
            />
          </div>
          <div className="flex flex-col gap-2">
            <label htmlFor={ids.fecha} className="text-sm font-semibold">
              Día
            </label>
            <input
              id={ids.fecha}
              type="date"
              max={hoy}
              value={fecha}
              onChange={(e) => setFecha(e.target.value || hoy)}
              required
              className={CAMPO}
            />
          </div>
        </div>

        <m.button
          type="submit"
          whileTap={TOQUE}
          disabled={guardando}
          className="btn-principal disabled:opacity-70"
        >
          {guardando
            ? 'Guardando…'
            : producto && montoNum !== undefined
              ? `Anotar venta · ${formatoBs(montoNum)}`
              : 'Anotar venta'}
        </m.button>
      </form>

      <section className="flex flex-col gap-3">
        <div className="flex items-baseline justify-between gap-3">
          <h3 className="font-semibold">
            {fecha === hoy ? 'Vendido hoy' : `Vendido el ${fechaLarga(fecha)}`}
          </h3>
          <span className="text-gris text-sm tabular-nums">
            {unidades} {unidades === 1 ? 'producto' : 'productos'} · Total {formatoBs(totalDia)}
          </span>
        </div>
        {delDia.length === 0 ? (
          <p className="text-gris text-sm">Todavía no anotaste ventas este día.</p>
        ) : (
          <ul className="flex flex-col gap-2">
            <AnimatePresence initial={false}>
              {delDia.map((v) => (
                <m.li
                  key={v.id}
                  layout
                  initial={{ opacity: 0, x: -12 }}
                  animate={{ opacity: 1, x: 0 }}
                  exit={{ opacity: 0, x: 24 }}
                  className="border-borde flex items-center justify-between gap-3 rounded-xl border p-3"
                >
                  <span className="min-w-0 text-sm">
                    <b className="tabular-nums">{hora12(v.hora)}</b> ·{' '}
                    {v.cantidad > 1 && `${v.cantidad} × `}
                    {v.producto} · {formatoBs(v.monto)}
                  </span>
                  <button
                    type="button"
                    className={`shrink-0 rounded-lg px-2 py-1 text-sm font-semibold ${porQuitar === v.id ? 'bg-rojo text-white' : 'text-rojo underline'}`}
                    onBlur={() => setPorQuitar(undefined)}
                    onClick={() => {
                      if (porQuitar !== v.id) return setPorQuitar(v.id);
                      setPorQuitar(undefined);
                      datos
                        .quitarVenta(v.id)
                        .then(() => avisar('Venta quitada.'))
                        .catch((err: Error) => avisar(err.message));
                    }}
                  >
                    {porQuitar === v.id ? '¿Quitar? Toca otra vez' : 'Quitar'}
                  </button>
                </m.li>
              ))}
            </AnimatePresence>
          </ul>
        )}
      </section>
    </div>
  );
}

function BotonOpcion(p: {
  activo: boolean;
  onClick: () => void;
  punteado?: boolean;
  children: ReactNode;
}) {
  return (
    <m.button
      type="button"
      whileTap={TOQUE}
      aria-pressed={p.activo}
      onClick={p.onClick}
      className={`flex min-h-14 items-center rounded-xl border px-3 py-2 text-left text-sm leading-tight font-semibold transition-colors ${p.punteado ? 'border-dashed' : ''} ${p.activo ? 'border-laton bg-laton/10' : 'border-borde'}`}
    >
      {p.children}
    </m.button>
  );
}
