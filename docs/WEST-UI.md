# West UI

Base visual compartida. Vive en `src/west-ui.css` (se carga al final) y en `src/components/ui/kit/`.

## Dirección

- Superficies planas, sin borde ni degradado. La jerarquía sale del tamaño y del color de fondo, no de las líneas.
- Una tarjeta no lleva otra tarjeta dentro. Las filas se separan con aire o con `--w-sep`.
- El color dice algo: el curso, el estado o la acción principal. Una acción principal por vista.
- Esquinas iguales en los cuatro lados. La única excepción es el corte de `Card`, que aloja su botón.
- Títulos en mayúscula inicial. Nada de texto monoespaciado en mayúsculas para rotular.
- Los números que cambian usan `font-variant-numeric: tabular-nums`.

## Variables

| Uso | Variables |
|---|---|
| Rellenos sobre cualquier fondo | `--w-fill-1`, `--w-fill-2`, `--w-fill-3` (de menos a más) |
| Tarjeta, ventana emergente, separador | `--w-card`, `--w-raised`, `--w-sep` |
| Radios | `--w-r-xs`, `--w-r-sm`, `--w-r-md`, `--w-r-lg`, `--w-r-xl`; botones y campos: `--action-radius` |
| Alto de controles | `--w-ctl-sm` 28, `--w-ctl` 34, `--w-ctl-lg` 42 |
| Movimiento | `--w-ease` para entrar y mover, `--w-spring` para lo que se toca; `--w-fast`, `--w-med`, `--w-slow` |

Texto y acento siguen en `--ink`, `--ink-2`, `--ink-3` y `--accent`. Todo se deriva de ellos, así que los temas y los fondos personalizados funcionan solos.

## Componentes

```tsx
import { Button, IconButton, Segmented, Switch, Wheel, WheelColumn, Card, Ring } from '../ui/kit';
```

- `Button`: `variant` `plain | primary | tinted | ghost | danger`, `size` `sm | md | lg`.
- `IconButton`: redondo; `label` es obligatorio.
- `Segmented`: el fondo se desliza hasta la opción elegida.
- `Switch`: también se aplica a `<input type="checkbox" role="switch">`.
- `Wheel` y `WheelColumn`: rueda de números. `WestTimePicker` ya la usa.
- `Card`: con `action` recorta la esquina superior derecha y pone ahí el botón.
- `Ring`: anillo de progreso, `value` de 0 a 1.

Las clases `btn-primary`, `btn-secondary`, `btn-ghost`, `data-app-action`, `input-base`, `workspace-segmented`, `duration-range` y `duration-presets` ya tienen el estilo nuevo: no hace falta tocarlas. Para menús y listas flotantes, `w-pop` y `w-menu-item`. Para meses, `w-cal`.

No añadas otra regla general para `.btn-*` en otra hoja: se corrige en `west-ui.css`.
