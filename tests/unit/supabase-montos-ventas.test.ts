/**
 * 0008_montos_y_ventas.sql: el corte anotado a mano guarda el monto cobrado,
 * y solo el administrador puede ver, anotar y quitar ventas de productos.
 */
import { readFileSync } from 'node:fs';
import type { PGlite } from '@electric-sql/pglite';
import { beforeAll, describe, expect, it } from 'vitest';
import { ahoraEn } from '../../src/lib/tiempo';
import { como, crearBase, errorDe } from './db-prueba';

const leer = (archivo: string) =>
  readFileSync(new URL(`../../supabase/migrations/${archivo}`, import.meta.url), 'utf8');

const DUENO = '11111111-1111-1111-1111-111111111111';
const CURIOSO = '22222222-2222-2222-2222-222222222222';
const hoy = ahoraEn('America/La_Paz').fecha;

let db: PGlite;

const registrar = (
  usuario: string | null,
  servicio: string,
  monto: number | null,
  hora = '10:00',
) =>
  como(db, usuario, () =>
    db.query<{ id: string }>(
      `select * from registrar_corte('apu', $1, $2::date, $3::time, 30, null, $4)`,
      [servicio, hoy, hora, monto],
    ),
  );

beforeAll(async () => {
  db = await crearBase([
    '0001_reservas.sql',
    '0002_admin.sql',
    '0003_cortes_manuales.sql',
    '0004_lista_negra.sql',
    '0005_seguridad.sql',
  ]);
  await db.exec('create role service_role nologin;');
  await db.exec(leer('0006_respaldo.sql'));
  await db.exec(leer('0007_borrar_citas.sql'));
  await db.exec(leer('0008_montos_y_ventas.sql'));
  await db.exec(leer('0008_montos_y_ventas.sql')); // se puede volver a correr
  await db.exec(`
    insert into auth.users (id, email) values
      ('${DUENO}', 'dueno@ejemplo.com'), ('${CURIOSO}', 'curioso@ejemplo.com');
    insert into administradores (user_id, nombre) values ('${DUENO}', 'Dueño');
  `);
});

describe('monto en cortes manuales', () => {
  it('guarda el monto cobrado de un combinado escrito a mano', async () => {
    const r = await registrar(DUENO, '  Corte + barba   + tinte ', 95);
    const fila = await db.query<{ servicio: string; monto: number; estado: string }>(
      'select servicio, monto, estado from reservas where id = $1',
      [r.rows[0]!.id],
    );
    expect(fila.rows[0]).toEqual({
      servicio: 'Corte + barba + tinte',
      monto: 95,
      estado: 'asistio',
    });
  });

  it('sin monto queda vacío (el panel usa el precio de la lista)', async () => {
    const r = await registrar(DUENO, 'Corte normal', null, '10:30');
    const fila = await db.query<{ monto: number | null }>(
      'select monto from reservas where id = $1',
      [r.rows[0]!.id],
    );
    expect(fila.rows[0]!.monto).toBeNull();
  });

  it('rechaza montos negativos o absurdos y servicios vacíos', async () => {
    expect(await errorDe(registrar(DUENO, 'Corte normal', -5))).toBe('DATOS_INVALIDOS');
    expect(await errorDe(registrar(DUENO, 'Corte normal', 20000))).toBe('DATOS_INVALIDOS');
    expect(await errorDe(registrar(DUENO, '   ', 40))).toBe('DATOS_INVALIDOS');
  });

  it('solo el administrador puede registrar cortes', async () => {
    expect(await errorDe(registrar(CURIOSO, 'Corte normal', 40))).toBe('SIN_PERMISO');
    expect(await errorDe(registrar(null, 'Corte normal', 40))).toMatch(/permission denied/);
  });

  it('la versión vieja sin monto ya no existe', async () => {
    const r = await db.query(
      `select 1 from pg_proc where proname = 'registrar_corte' and pronargs = 6`,
    );
    expect(r.rows).toHaveLength(0);
  });
});

describe('ventas de productos', () => {
  it('el dueño anota, ve y quita una venta', async () => {
    const nueva = await como(db, DUENO, () =>
      db.query<{ id: string }>(
        `insert into ventas (producto, cantidad, monto) values ('Cera telaraña Bandido', 2, 70)
         returning id`,
      ),
    );
    const id = nueva.rows[0]!.id;
    const vistas = await como(db, DUENO, () => db.query('select * from ventas'));
    expect(vistas.rows).toHaveLength(1);
    const borrada = await como(db, DUENO, () =>
      db.query('delete from ventas where id = $1 returning id', [id]),
    );
    expect(borrada.rows).toHaveLength(1);
  });

  it('otro usuario no ve ni anota ventas, y el público no tiene acceso', async () => {
    await db.exec(`insert into ventas (producto, cantidad, monto) values ('Minoxidil', 1, 120)`);
    const vistas = await como(db, CURIOSO, () => db.query('select * from ventas'));
    expect(vistas.rows).toHaveLength(0);
    expect(
      await errorDe(
        como(db, CURIOSO, () =>
          db.query(`insert into ventas (producto, cantidad, monto) values ('Falsa', 1, 1)`),
        ),
      ),
    ).toMatch(/row-level security/);
    expect(await errorDe(como(db, null, () => db.query('select * from ventas')))).toMatch(
      /permission denied/,
    );
  });

  it('rechaza cantidades y montos fuera de rango', async () => {
    const insertar = (cantidad: number, monto: number) =>
      como(db, DUENO, () =>
        db.query(`insert into ventas (producto, cantidad, monto) values ('Cera', $1, $2)`, [
          cantidad,
          monto,
        ]),
      );
    expect(await errorDe(insertar(0, 10))).toMatch(/check constraint/);
    expect(await errorDe(insertar(1, -1))).toMatch(/check constraint/);
  });

  it('la clave de respaldo puede leer las ventas', async () => {
    await db.exec('set role service_role;');
    try {
      const r = await db.query('select count(*) from ventas');
      expect(r.rows).toHaveLength(1);
    } finally {
      await db.exec('reset role;');
    }
  });
});
