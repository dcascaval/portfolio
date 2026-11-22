import { useEffect, useState } from 'react';
import clsx from 'clsx';
import { RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import type { AnyParams, NumberParam, ParamSpec, ParamValue } from './params';
import { optionLabel, optionValue, stepOf } from './params';

type ParamPanelProps = {
    params?: AnyParams;
    title?: string;
    description?: string;
};

// Toggle button (top-left) plus a floating panel listing the scene's parameters. It lives outside
// the r3f Canvas container, so pointer and wheel events on it never reach OrbitControls.
export function ParamPanel({ params, title, description }: ParamPanelProps) {
    const [open, setOpen] = useState(false);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const hasParams = params && params.schema.length > 0;

    return (
        <>
            <button
                type='button'
                aria-label={open ? 'Close parameters' : 'Open parameters'}
                aria-expanded={open}
                onClick={() => setOpen(o => !o)}
                className='fixed left-3 top-3 z-20 grid size-8 place-items-center rounded-md text-neutral-400 transition-[color,background-color,transform] duration-150 ease-out hover:bg-white/10 hover:text-neutral-100 active:scale-[0.94] motion-reduce:active:scale-100'>
                {open ? <X className='size-4' /> : <SlidersHorizontal className='size-4' />}
            </button>

            <aside
                aria-hidden={!open}
                // `inert` keeps the hidden panel out of the tab order (React 18 has no typed prop).
                {...(!open && { inert: '' })}
                className={clsx(
                    'fixed left-3 top-14 z-10 flex max-h-[calc(100dvh-4.25rem)] w-72 flex-col overflow-hidden rounded-xl border border-white/10 bg-neutral-900/70 text-neutral-200 shadow-2xl shadow-black/40 backdrop-blur-md',
                    'transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-opacity',
                    open ? 'translate-x-0 opacity-100' : 'pointer-events-none -translate-x-[calc(100%+1rem)] opacity-0'
                )}>
                <header className='flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3'>
                    <div className='min-w-0'>
                        {title && <h1 className='truncate text-sm font-medium text-neutral-100'>{title}</h1>}
                        {description && <p className='mt-0.5 text-xs text-neutral-400'>{description}</p>}
                    </div>
                    {hasParams && (
                        <button
                            type='button'
                            onClick={params.reset}
                            title='Reset parameters'
                            className='-mr-1 flex shrink-0 items-center gap-1 rounded-md px-1.5 py-1 text-xs text-neutral-400 transition-colors duration-150 hover:bg-white/10 hover:text-neutral-100'>
                            <RotateCcw className='size-3' />
                            Reset
                        </button>
                    )}
                </header>

                <div className='overflow-y-auto overscroll-contain px-4 py-3'>
                    {hasParams ? (
                        <ul className='flex flex-col gap-3'>
                            {params.schema.map(spec => (
                                <li key={spec.key}>
                                    <ParamControl spec={spec} value={params.values[spec.key]} onChange={v => params.set(spec.key, v)} />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className='text-xs text-neutral-500'>No parameters.</p>
                    )}
                </div>
            </aside>
        </>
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
                    className='pointer-events-none absolute left-0 top-full z-10 mt-1 w-56 rounded-md border border-white/10 bg-neutral-950/95 px-2 py-1.5 text-xs leading-snug text-neutral-300 opacity-0 shadow-lg transition-opacity duration-150 ease-out group-hover:opacity-100 group-hover:delay-300'>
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
    const decimals = spec.kind === 'int' ? 0 : Math.min(4, Math.max(0, -Math.floor(Math.log10(step))));
    const commit = (raw: number) => {
        if (!Number.isFinite(raw)) return;
        const clamped = Math.min(spec.max, Math.max(spec.min, raw));
        onChange(spec.kind === 'int' ? Math.round(clamped) : clamped);
    };
    return (
        <div className='flex flex-col gap-1'>
            <div className='flex items-center justify-between gap-3'>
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
                className='h-1 w-full cursor-pointer accent-neutral-200'
            />
        </div>
    );
}
