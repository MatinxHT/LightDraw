// SPDX-License-Identifier: GPL-3.0-only

import { useRef, useState, type ReactNode, type CSSProperties } from 'react'
import {
  ChevronDown,
  Group as GroupIcon,
  Layers3,
  PanelRightClose,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  Trash2,
  Ungroup,
} from 'lucide-react'
import { displayName, nextName, type T } from '../i18n/catalog'
import { Button, Glyph } from './Controls'
import { primary, selectionFor } from '../canvas/geometry'
import { commit, type Workspace } from '../scene/history'
import {
  angle,
  canRotate,
  distance,
  handle,
  isArc,
  isLine,
  hasRadius,
  isGlass,
  isSource,
  itemTool,
  orientation,
  point,
  rad,
  removeItems,
  resized,
  sub,
  transform,
  uuid,
  type Group,
  type Item,
  type Mode,
  type Point,
  type Scene,
} from '../scene/model'

type Props = {
  mode: Mode
  doc: Workspace
  change: (patch: Partial<Workspace>) => void
  t: T
  close: () => void
  onInput: (dirty: boolean) => void
}

interface FieldProps {
  label: string
  value: string | number
  unit?: string
  min?: number
  max?: number
  onCommit: (value: string) => void
}

function Field({ label, value, unit, onCommit, min = -1e9, max = 1e9 }: FieldProps) {
  const [draft, setDraft] = useState<string>()
  const numeric = typeof value === 'number'
  const text = numeric ? String(+value.toFixed(4)) : value
  return (
    <label className="field">
      <span>{label}</span>
      <span className="inputbox">
        <input
          aria-label={label}
          type={numeric ? 'number' : 'text'}
          step={numeric ? 'any' : undefined}
          maxLength={120}
          min={min}
          max={max}
          value={draft ?? text}
          onChange={(e) => setDraft(e.target.value)}
          onFocus={(e) => e.target.select()}
          onBlur={(e) => {
            if (
              draft !== undefined &&
              e.target.value.trim() &&
              e.target.value !== text &&
              e.target.validity.valid
            )
              onCommit(e.target.value.trim())
            setDraft(undefined)
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing) return
            if (e.key === 'Enter') e.currentTarget.blur()
            if (e.key === 'Escape') {
              e.currentTarget.value = text
              e.currentTarget.blur()
              e.stopPropagation()
            }
          }}
        />
        {unit && <small>{unit}</small>}
      </span>
    </label>
  )
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="section">
      <h3>{title}</h3>
      {children}
    </section>
  )
}

function Properties({ doc, change, mode, t }: Props) {
  const { scene, selection } = doc
  const { item, group, pivot } = primary(scene, selection)
  const sliderStart = useRef<Workspace | null>(null)
  const [step, setStep] = useState(15)
  const [more, setMore] = useState(false)
  if (!item)
    return (
      <div className="nothing">
        <SlidersHorizontal />
        {t('选择元件以编辑属性', 'Select an element to edit its properties.')}
      </div>
    )
  const k = item.kind
  const multi = selection.length > 1
  const arc = isArc(k),
    line = isLine(k),
    glass = isGlass(k),
    grating = k === 'grating' || k === 'transmissionGrating' || k === 'concaveGrating',
    lens = k === 'convexLens' || k === 'concaveLens'
  const length = distance(item.a, item.b)
  const rotation = orientation(item)
  const apply = (scene: Scene) => change(commit(doc, scene))
  function update(patch: Partial<Item>, base = doc) {
    change(
      commit(base, {
        ...scene,
        items: scene.items.map((i) => (i.id === item!.id ? { ...i, ...patch } : i)),
      }),
    )
  }
  function editGroup(patch: Partial<Group>) {
    apply({
      ...scene,
      groups: scene.groups.map((g) => (g.id === group?.id ? { ...g, ...patch } : g)),
    })
  }
  function toggleGroup() {
    const ids = new Set(selection)
    const groups = scene.groups.filter((g) => !g.memberIds.some((id) => ids.has(id)))
    if (!group)
      groups.push({
        id: uuid(),
        memberIds: selection,
        primaryMemberId: item!.id,
        name: nextName(t('组合', 'Group'), groups),
      })
    apply({ ...scene, groups })
  }
  const rotate = (deg: number) => apply(transform(scene, selection, pivot, point(0, 0), deg))
  const num = (
    label: string,
    value: number,
    unit: string,
    run: (value: number) => void,
    min = -1e9,
    max = 1e9,
  ) => (
    <Field
      label={label}
      value={value}
      unit={unit}
      onCommit={(v) => run(Number(v))}
      min={min}
      max={max}
    />
  )
  const coords = (p: Point, run: (next: Point) => void, second = false) => (
    <div className="coords-fields">
      {num(second ? 'X₂' : 'X', p.x, '', (x) => run({ ...p, x }))}
      {num(second ? 'Y₂' : 'Y', p.y, '', (y) => run({ ...p, y }))}
    </div>
  )
  const ids = new Set(selection)
  const canHide = (i: Item) => ids.has(i.id) && !isSource(i.kind)
  const hidden = scene.items.filter(canHide).every((i) => i.hidden)
  const name = group?.name ?? displayName(item, t)
  return (
    <>
      <div className="identity">
        <div className="item-icon">{multi ? <GroupIcon /> : <Glyph kind={itemTool(item)} />}</div>
        {multi && !group ? (
          <strong>
            {selection.length} {t('个元件', 'elements')}
          </strong>
        ) : (
          <Field
            label={t('名称', 'Name')}
            value={name}
            onCommit={(name) =>
              group ? editGroup({ name }) : update({ name, exampleName: undefined })
            }
          />
        )}
        <Button
          label={t('删除选中', 'Delete selection')}
          onClick={() => change(commit(doc, removeItems(scene, selection), []))}
        >
          <Trash2 />
        </Button>
      </div>
      {mode === 'optical' && multi && (
        <div className="group-edit">
          <button className="outline" onClick={toggleGroup}>
            {group ? <Ungroup /> : <GroupIcon />}
            {group ? t('取消组合', 'Ungroup') : t('组合元件', 'Group')}
          </button>
          {group && (
            <label className="field">
              {t('主元件', 'Primary')}
              <select
                value={group.primaryMemberId}
                onChange={(e) => editGroup({ primaryMemberId: e.target.value })}
              >
                {scene.items
                  .filter((i) => ids.has(i.id))
                  .map((i) => (
                    <option key={i.id} value={i.id}>
                      {displayName(i, t)}
                    </option>
                  ))}
              </select>
            </label>
          )}
        </div>
      )}
      <Section title={t('几何参数', 'Geometry')}>
        <label className="minor">
          {arc ? t('顶点坐标', 'Vertex') : t('中心坐标', 'Center')} <small>mm</small>
        </label>
        {coords(pivot, (p) => apply(transform(scene, selection, pivot, sub(p, pivot))))}
        {line &&
          !multi &&
          num(t('长度', 'Length'), length, 'mm', (n) => update(resized(item, n)), 0.001)}
        {k === 'slab' &&
          !multi &&
          num(
            t('厚度', 'Thickness'),
            item.thickness,
            'mm',
            (thickness) => update({ thickness }),
            0.001,
          )}
        {hasRadius(k) &&
          !multi &&
          num(
            k === 'prism' ? t('外接圆半径', 'Circumradius') : t('半径', 'Radius'),
            item.radius,
            'mm',
            (radius) => update({ radius }),
            0.001,
          )}
        {arc && !multi && (
          <>
            {num(t('曲率半径', 'Radius'), length, 'mm', (n) => update(resized(item, n)), 0.001)}
            {num(t('圆心角', 'Arc'), item.arc, '°', (arc) => update({ arc }), 1, 359.9)}
          </>
        )}
        {canRotate(k) && (
          <>
            {num(t('角度', 'Angle'), rotation, '°', (n) => rotate(n - rotation))}
            <div className="step">
              {num(t('旋转步长', 'Step'), step, '°', setStep, 0.001, 360)}
              <Button
                label={t('逆时针', 'Counterclockwise')}
                onClick={() => rotate(mode === 'optical' ? -step : step)}
              >
                <RotateCcw />
              </Button>
              <Button
                label={t('顺时针', 'Clockwise')}
                onClick={() => rotate(mode === 'optical' ? step : -step)}
              >
                <RotateCw />
              </Button>
            </div>
            {!multi && (
              <>
                <button className="expand" aria-expanded={more} onClick={() => setMore(!more)}>
                  {arc ? t('曲率中心', 'Curvature center') : t('旋转点坐标', 'Rotation handle')}{' '}
                  <ChevronDown />
                </button>
                {more &&
                  coords(
                    arc ? item.b : handle(item),
                    (p) => {
                      if (distance(p, pivot) < 0.001) return
                      if (arc) update({ b: p })
                      else rotate(angle(pivot, p) - angle(pivot, handle(item)))
                    },
                    true,
                  )}
              </>
            )}
          </>
        )}
      </Section>
      {!multi &&
        mode === 'optical' &&
        (lens ||
          glass ||
          arc ||
          isSource(k) ||
          k === 'aperture' ||
          grating ||
          k === 'splitter') && (
          <Section title={t('光学参数', 'Optics')}>
            {isSource(k) && (
              <>
                <label className="field">
                  {t('光谱', 'Spectrum')}
                  <select
                    value={item.composite ? 'composite' : 'mono'}
                    onChange={(e) => {
                      const composite = e.target.value === 'composite'
                      update({ composite, wavelength: composite ? 550 : 580 })
                    }}
                  >
                    <option value="mono">{t('单色', 'Mono')}</option>
                    <option value="composite">{t('复色', 'Composite')}</option>
                  </select>
                </label>
                {item.composite ? (
                  <div className="colors">450 / 550 / 650 nm</div>
                ) : (
                  num(
                    t('波长', 'Wavelength'),
                    item.wavelength,
                    'nm',
                    (wavelength) => update({ wavelength }),
                    0.001,
                  )
                )}
                {k === 'pointSource' &&
                  num(
                    t('发射角', 'Spread'),
                    item.spread,
                    '°',
                    (spread) => update({ spread }),
                    1,
                    360,
                  )}
              </>
            )}
            {arc &&
              num(
                t('焦距', 'Focal length'),
                length / 2,
                'mm',
                (n) => update(resized(item, n * 2)),
                0.001,
              )}
            {glass &&
              num(
                t('折射率', 'Index (n)'),
                item.refractiveIndex,
                '',
                (refractiveIndex) => update({ refractiveIndex }),
                1,
                4,
              )}
            {glass && item.refractiveIndex > 1 && (
              <div className="field">
                {t('临界角', 'Critical angle')}
                {item.dispersion !== 'none' && ' (550 nm)'}
                <strong>{(Math.asin(1 / item.refractiveIndex) / rad).toFixed(2)}°</strong>
              </div>
            )}
            {lens &&
              num(t('焦距', 'Focal length'), item.focal, 'mm', (focal) => update({ focal }), 0.001)}
            {(lens || glass) && (
              <>
                <label className="field">
                  {t('色散模式', 'Dispersion')}
                  <select
                    value={item.dispersion}
                    onChange={(e) => update({ dispersion: e.target.value as Item['dispersion'] })}
                  >
                    <option value="none">{t('无色散', 'None')}</option>
                    <option value="normal">{t('正常色散', 'Normal')}</option>
                    <option value="anomalous">{t('反常色散', 'Anomalous')}</option>
                  </select>
                </label>
                {item.dispersion !== 'none' && (
                  <label className="field level">
                    {t('色散等级', 'Level')}
                    <input
                      type="range"
                      style={{ '--value': item.level * 10 + '%' } as CSSProperties}
                      aria-label={t('色散等级', 'Level')}
                      min="0"
                      max="10"
                      value={item.level}
                      onPointerDown={(e) => {
                        sliderStart.current = doc
                        e.currentTarget.setPointerCapture(e.pointerId)
                      }}
                      onLostPointerCapture={() => {
                        sliderStart.current = null
                      }}
                      onChange={(e) =>
                        update({ level: +e.target.value }, sliderStart.current ?? doc)
                      }
                    />
                    <output>{item.level}</output>
                  </label>
                )}
              </>
            )}
            {k === 'splitter' && (
              <>
                {num(
                  t('透射率', 'Transmission'),
                  item.transmission * 100,
                  '%',
                  (value) => update({ transmission: value / 100 }),
                  0,
                  100,
                )}
                <div className="field">
                  {t('反射率', 'Reflection')}
                  <strong>{+((1 - item.transmission) * 100).toFixed(4)}%</strong>
                </div>
              </>
            )}
            {k === 'aperture' &&
              num(
                t('通孔', 'Opening'),
                item.opening,
                'mm',
                (opening) => update({ opening }),
                0,
                length,
              )}
            {grating &&
              num(
                t('刻线密度', 'Grooves'),
                item.grooves,
                t('线/mm', '/mm'),
                (grooves) => update({ grooves }),
                0.001,
              )}
          </Section>
        )}
      {!multi && mode !== 'optical' && (
        <Section
          title={
            mode === 'electrostatic' ? t('电场参数', 'Electric field') : t('电流参数', 'Current')
          }
        >
          {k === 'charge'
            ? num(t('电荷量', 'Charge'), item.charge, 'nC', (charge) => update({ charge }))
            : k === 'plate'
              ? num(t('电势', 'Potential'), item.potential, 'V', (potential) =>
                  update({ potential }),
                )
              : num(t('电流', 'Current'), item.current, 'A', (current) => update({ current }))}
          <p className="subtext">
            {k === 'charge'
              ? t('正值表示正电荷，负值表示负电荷。', 'The sign sets charge polarity.')
              : k === 'plate'
                ? t('导体平板保持设定电势。', 'The plate is held at this potential.')
                : t(
                    '改变电流正负可反转方向。点表示穿出平面，叉表示穿入平面。',
                    'Negate current to reverse it. Dots point out of the plane, crosses into it.',
                  )}
          </p>
        </Section>
      )}
      {mode === 'optical' && scene.items.some(canHide) && (
        <div className="visibility">
          <label>
            {t('暂时隐藏', 'Bypass optics')}
            <input
              type="checkbox"
              role="switch"
              checked={hidden}
              onChange={() =>
                apply({
                  ...scene,
                  items: scene.items.map((i) => (canHide(i) ? { ...i, hidden: !hidden } : i)),
                })
              }
            />
          </label>
          <p className="subtext">
            {t('隐藏后光线直接穿过元件', 'Rays pass through hidden elements.')}
          </p>
        </div>
      )}
    </>
  )
}

export function Inspector(props: Props) {
  const { doc, change, t, close, onInput } = props
  const [layers, setLayers] = useState(false)
  const { scene, selection } = doc
  return (
    <aside
      className="right"
      onInput={(e) => {
        if (e.target instanceof HTMLInputElement && ['text', 'number'].includes(e.target.type))
          onInput(true)
      }}
      onBlur={() => onInput(false)}
    >
      <div className="panel-head">
        <button aria-pressed={!layers} onClick={() => setLayers(false)}>
          <SlidersHorizontal />
          {t('属性', 'Properties')}
        </button>
        <button aria-pressed={layers} onClick={() => setLayers(true)}>
          <Layers3 />
          {t('场景', 'Scene')}
        </button>
        <Button label={t('收起属性', 'Close properties')} onClick={close}>
          <PanelRightClose />
        </Button>
      </div>
      <div className="panel-body">
        {layers ? (
          <div className="layers">
            <Field
              label={t('场景名称', 'Scene name')}
              value={displayName(scene, t)}
              onCommit={(name) => change(commit(doc, { ...scene, name, exampleName: undefined }))}
            />
            <h3>
              {t('场景元件', 'Elements')} · {scene.items.length}
            </h3>
            {scene.items.map((i) => (
              <button
                key={i.id}
                aria-pressed={selection.includes(i.id)}
                onClick={(e) => {
                  const ids = selectionFor(scene, i.id)
                  const next = e.shiftKey
                    ? selection.includes(i.id)
                      ? selection.filter((id) => !ids.includes(id))
                      : [...ids, ...selection]
                    : ids
                  change({ selection: next, tool: 'select' })
                }}
                onDoubleClick={() => setLayers(false)}
              >
                <Glyph kind={itemTool(i)} />
                <span>{displayName(i, t)}</span>
                {i.hidden && '◌'}
              </button>
            ))}
          </div>
        ) : (
          <Properties {...props} key={selection[0]} />
        )}
      </div>
    </aside>
  )
}
