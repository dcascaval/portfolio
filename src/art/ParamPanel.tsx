import { useState, type CSSProperties } from 'react';
import clsx from 'clsx';
import { RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { AnyParams, NumberParam, ParamSpec, ParamValue } from './params';
import { decimalsOf, optionLabel, optionValue, stepOf } from './params';
import { SidePanel } from './SidePanel';
import { HomeButton } from './HomeButton';

// Left-hand panel listing the scene's parameters; closed by default.
export function ParamPanel({ params }: { params?: AnyParams }) {
    const [open, setOpen] = useState(false);
    const hasParams = params && params.schema.length > 0;

    return (
        <SidePanel
            side='left'
            open={open}
            setOpen={setOpen}
            label='parameters'
            beside={<HomeButton />}
            icon={<SlidersHorizontal className='size-4' />}
            header={
                <>
                    <h2 className='text-sm font-medium leading-6 text-neutral-100'>Parameters</h2>
                    {hasParams && (
                        <button
                            type='button'
                            onClick={params.reset}
                            title='Reset parameters'
                            className='-mr-1 grid size-6 shrink-0 place-items-center rounded-full text-xs text-neutral-400 hover:bg-white/10 hover:text-neutral-100'>
                            <RotateCcw className='size-3' />
                        </button>
                    )}
                </>
            }>
            {hasParams ? (
                <ul className='flex select-none flex-col gap-3'>
                    {params.schema.map(spec => (
                        <li key={spec.key} className='relative hover:z-10'>
                            <ParamControl spec={spec} value={params.values[spec.key]} onChange={v => params.set(spec.key, v)} />
                        </li>
                    ))}
                </ul>
            ) : (
                <p className='text-xs text-neutral-500'>No parameters.</p>
            )}
        </SidePanel>
    );
}

function Label({ spec, htmlFor }: { spec: ParamSpec; htmlFor: string }) {
    return (
        <span className='group relative min-w-0'>
            <label
                htmlFor={htmlFor}
                className={clsx(
                    'block truncate text-xs text-neutral-300',
                    spec.tooltip && 'cursor-help underline decoration-neutral-600 decoration-dotted underline-offset-[3px]'
                )}>
                {spec.label}
            </label>
            {spec.tooltip && (
                <span
                    role='tooltip'
                    className='pointer-events-none absolute left-0 top-full z-10 mt-1 w-56 rounded-md border border-white/10 bg-neutral-950/95 px-2 py-1.5 text-xs leading-snug text-neutral-300 shadow-lg hidden group-hover:block animate-in fade-in-0 fill-mode-both duration-150 ease-out [animation-delay:300ms]'>
                    {spec.tooltip}
                </span>
            )}
        </span>
    );
}

function ParamControl({ spec, value, onChange }: { spec: ParamSpec; value: ParamValue; onChange: (v: ParamValue) => void }) {
    const id = `param-${spec.key}`;
    switch (spec.kind) {
        case 'number':
        case 'int':
            return <NumberControl id={id} spec={spec} value={value as number} onChange={onChange} />;
        case 'bool':
            return (
                <div className='flex items-center justify-between gap-3'>
                    <Label spec={spec} htmlFor={id} />
                    <button
                        id={id}
                        type='button'
                        role='switch'
                        aria-checked={value as boolean}
                        onClick={() => onChange(!value)}
                        className={clsx(
                            'relative h-4 w-7 shrink-0 rounded-full transition-colors duration-150 ease-out',
                            value ? 'bg-neutral-200' : 'bg-white/15'
                        )}>
                        <span
                            className={clsx(
                                'absolute left-0.5 top-0.5 size-3 rounded-full bg-neutral-900 transition-transform duration-150 ease-out',
                                value && 'translate-x-3'
                            )}
                        />
                    </button>
                </div>
            );
        case 'select':
            return (
                <div className='flex items-center justify-between gap-3'>
                    <Label spec={spec} htmlFor={id} />
                    <select
                        id={id}
                        value={value as string}
                        onChange={e => onChange(e.target.value)}
                        className='max-w-[60%] rounded-md border border-white/10 bg-neutral-800/80 px-1.5 py-0.5 text-xs text-neutral-200 outline-none focus-visible:ring-1 focus-visible:ring-neutral-400'>
                        {spec.options.map(o => (
                            <option key={optionValue(o)} value={optionValue(o)}>
                                {optionLabel(o)}
                            </option>
                        ))}
                    </select>
                </div>
            );
        case 'color':
            return (
                <div className='flex items-center justify-between gap-3'>
                    <Label spec={spec} htmlFor={id} />
                    <span className='flex items-center gap-2'>
                        <span className='font-mono text-[11px] tabular-nums text-neutral-400'>{value as string}</span>
                        <input
                            id={id}
                            type='color'
                            value={value as string}
                            onChange={e => onChange(e.target.value)}
                            className='size-5 cursor-pointer rounded border border-white/15 bg-transparent p-0 [&::-moz-color-swatch]:border-0 [&::-webkit-color-swatch-wrapper]:p-0 [&::-webkit-color-swatch]:rounded-[3px] [&::-webkit-color-swatch]:border-0'
                        />
                    </span>
                </div>
            );
    }
}

function NumberControl({ id, spec, value, onChange }: { id: string; spec: NumberParam; value: number; onChange: (v: number) => void }) {
    const step = stepOf(spec);
    const decimals = decimalsOf(spec);
    const commit = (raw: number) => {
        if (!Number.isFinite(raw)) return;
        const clamped = Math.min(spec.max, Math.max(spec.min, raw));
        onChange(spec.kind === 'int' ? Math.round(clamped) : clamped);
    };
    return (
        <div className='flex flex-col gap-1'>
            <div className='flex -translate-y-px items-center justify-between gap-3'>
                <Label spec={spec} htmlFor={id} />
                <input
                    type='number'
                    aria-label={`${spec.label} value`}
                    value={Number(value.toFixed(decimals))}
                    min={spec.min}
                    max={spec.max}
                    step={step}
                    onChange={e => commit(e.target.valueAsNumber)}
                    className='w-16 rounded bg-transparent text-right font-mono text-[11px] tabular-nums text-neutral-400 outline-none [appearance:textfield] focus:text-neutral-100 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none'
                />
            </div>
            <input
                id={id}
                type='range'
                value={value}
                min={spec.min}
                max={spec.max}
                step={step}
                onChange={e => commit(e.target.valueAsNumber)}
                className='param-range'
                style={{ '--fill': (value - spec.min) / (spec.max - spec.min) } as CSSProperties}
            />
        </div>
    );
}
