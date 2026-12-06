# Junta – Control de fondo

App web para celular para llevar el control de una junta: aportes mensuales, préstamos con interés, multas y reparto de fin de año.
Los datos se guardan en **Supabase** (base de datos gratuita en la nube) con inicio de sesión.

## Reglas que implementa

| Regla | Valor por defecto (editable en *Más → Editar configuración*) |
|---|---|
| Aporte mensual | S/ 200 por cupo |
| Reuniones | Primer domingo de cada mes (12 reuniones; la primera es la fecha de inicio) |
| Préstamos | Solo socios, en cuotas fijas mensuales |
| Interés | 5 % del monto, repartido en las cuotas. Ej: S/ 200 en 2 meses → 2 cuotas de S/ 105 |
| Tope | La deuda de capital de un socio no puede superar S/ 2600 por cupo (ni el dinero en caja) |
| Multas | S/ 5 por no pagar el día de la reunión, S/ 2 por llegar tarde (se marcan a mano) |
| Cupos | Un socio puede jugar varios cupos: aporte, tope y reparto se multiplican |
| Reparto | Al cierre, lo que hay en caja se divide igual por cupo. Quien eligió abarrotes recibe *(valor de abarrotes × cupos)* en víveres y el resto en efectivo |
| Cierre | Para cerrar, todos los préstamos deben estar pagados. El nuevo periodo empieza el mismo día, con los mismos socios |

## Instalación (una sola vez)

### 1. Crear la base de datos en Supabase
1. Entra a <https://supabase.com>, crea una cuenta y un **New project** (plan gratis).
2. En el proyecto ve a **SQL Editor → New query**, pega todo el contenido de [`supabase/schema.sql`](supabase/schema.sql) y pulsa **Run**.
3. Ve a **Project Settings → API** y copia:
   - **Project URL** (ej. `https://abcd.supabase.co`)
   - **anon public key**

### 2. Primer ingreso
1. Abre la app en el celular. Te pedirá la *Project URL* y la *anon key* (solo la primera vez).
2. Pulsa **Crear cuenta** con tu correo y contraseña. Si Supabase te pide confirmar el correo, revisa tu bandeja y luego ingresa.
3. **Recomendado:** en Supabase ve a **Authentication → Sign In / Providers** y desactiva **Allow new users to sign up**, para que nadie más pueda crear una cuenta.

> Cada usuario solo ve sus propios datos (Row Level Security), así que la *anon key* puede ser pública sin problema.

Opcional: en lugar de escribir los datos en el celular, ponlos en `config.js` y vuelve a publicar.

### 3. Instalar como app
En el celular, abre la página y elige **“Agregar a pantalla de inicio”** (Chrome: menú ⋮; iPhone/Safari: botón Compartir).

## Uso diario
- **Inicio:** dinero en caja, cuánto está prestado, intereses y multas ganados, próxima reunión.
- **Reunión:** el día de la reunión, toca *Cobrar aporte*, las cuotas de préstamo que vencen y agrega multas (*+ Tarde*, *+ No pagó*).
- **Préstamos:** *＋ Préstamo* muestra cuánto puede pedir el socio y el cronograma de cuotas antes de confirmar.
- **Socios:** nombre, teléfono (enlace a WhatsApp), cupos, si recibe abarrotes, y su estado de deudas.
- **Más:** configuración, calendario, otros ingresos/gastos, reparto/cierre, cambio de periodo y **descargar respaldo**.

## Archivos
- `index.html`, `styles.css`, `app.js`: la app (sin compilación, HTML + JS).
- `logic.js`: cálculos (cuotas, caja, topes, reparto).
- `supabase/schema.sql`: tablas y seguridad.
