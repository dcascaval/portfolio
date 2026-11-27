import { useEffect, useRef, useState, type CSSProperties, type DragEvent } from 'react';
import clsx from 'clsx';
import { FileUp, ImageUp, RotateCcw, SlidersHorizontal } from 'lucide-react';
import type { AnyParams, FileParam, NumberParam, ParamSpec, ParamValue } from './params';
import { accepts, decimalsOf, fileName, fileUrl, optionLabel, optionValue, pickedFile, stepOf } from './params';
import { SidePanel } from './SidePanel';
import { HomeButton } from './HomeButton';

// Left-hand panel listing the scene's parameters; closed by default.
export function ParamPanel({ params, sliderDebounce }: { params?: AnyParams; sliderDebounce?: number }) {
    const [open, setOpen] = useState(false);
    const hasParams = params && params.schema.length > 0;
    usePageFileDrop(params);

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
                            <ParamControl spec={spec} value={params.values[spec.key]} onChange={v => params.set(spec.key, v)} sliderDebounce={sliderDebounce} />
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

// A file dropped anywhere on the page sets the scene's first file param that accepts it.
function usePageFileDrop(params?: AnyParams) {
    const specs = params?.schema.filter((p): p is FileParam => p.kind === 'file');
    const set = params?.set;
    useEffect(() => {
        if (!specs?.length || !set) return;
        const over = (e: globalThis.DragEvent) => e.preventDefault();
        const drop = (e: globalThis.DragEvent) => {
            e.preventDefault();
            for (const file of e.dataTransfer?.files ?? []) {
                const spec = specs.find(p => accepts(p.accept, file));
                if (spec) return set(spec.key, fileUrl(file));
            }
        };
        window.addEventListener('dragover', over);
        window.addEventListener('drop', drop);
        return () => {
            window.removeEventListener('dragover', over);
            window.removeEventListener('drop', drop);
        };
    }, [specs?.map(p => p.key).join(), set]); // eslint-disable-line react-hooks/exhaustive-deps
}

const acceptedFile = (spec: FileParam, dt: DataTransfer | null) => Array.from(dt?.files ?? []).find(f => accepts(spec.accept, f));

function ParamControl({ spec, value, onChange, sliderDebounce }: { spec: ParamSpec; value: ParamValue; onChange: (v: ParamValue) => void; sliderDebounce?: number }) {
    const id = `param-${spec.key}`;
    switch (spec.kind) {
        case 'number':
        case 'int':
            return <NumberControl id={id} spec={spec} value={value as number} onChange={onChange} debounce={sliderDebounce} />;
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
            if (spec.segmented)
                return (
                    <div className='flex flex-col gap-1.5'>
                        <Label spec={spec} htmlFor={id} />
                        <div id={id} role='radiogroup' className='flex rounded-md bg-white/5 p-0.5'>
                            {spec.options.map(o => (
                                <button
                                    key={optionValue(o)}
                                    type='button'
                                    role='radio'
                                    aria-checked={value === optionValue(o)}
                                    onClick={() => onChange(optionValue(o))}
                                    className={clsx(
                                        'flex-1 rounded px-1 py-0.5 text-[11px] leading-4',
                                        value === optionValue(o) ? 'bg-neutral-200 text-neutral-900' : 'text-neutral-400 hover:text-neutral-100'
                                    )}>
                                    {optionLabel(o)}
                                </button>
                            ))}
                        </div>
                    </div>
                );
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
        case 'file':
            return <FileControl id={id} spec={spec} value={value as string} onChange={onChange} />;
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

// Click to pick a file, or drop one on it (or anywhere on the page). Images show a thumbnail, other files their name and size.
function FileControl({ id, spec, value, onChange }: { id: string; spec: FileParam; value: string; onChange: (v: string) => void }) {
    const [over, setOver] = useState(false);
    const image = spec.accept?.startsWith('image/');
    const pick = (file?: File) => file && onChange(fileUrl(file));
    const onDrop = (e: DragEvent) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        pick(acceptedFile(spec, e.dataTransfer));
    };
    const size = pickedFile(value)?.size;
    const Icon = image ? ImageUp : FileUp;
    return (
        <div className='flex flex-col gap-1.5'>
            <Label spec={spec} htmlFor={id} />
            <label
                onDragOver={e => (e.preventDefault(), setOver(true))}
                onDragLeave={() => setOver(false)}
                onDrop={onDrop}
                className={clsx(
                    'group/file relative block cursor-pointer overflow-hidden rounded-md border border-dashed',
                    image ? 'h-24' : 'h-12',
                    over ? 'border-neutral-300' : 'border-white/15 hover:border-white/40'
                )}>
                {image ? (
                    <img src={value} alt='' className='size-full object-cover opacity-80' />
                ) : (
                    <span className='flex size-full flex-col justify-center px-2.5'>
                        <span className='truncate font-mono text-[11px] text-neutral-200'>{fileName(value)}</span>
                        {size !== undefined && <span className='font-mono text-[11px] tabular-nums text-neutral-500'>{formatBytes(size)}</span>}
                    </span>
                )}
                <span
                    className={clsx(
                        'absolute inset-0 items-center justify-center gap-1.5 bg-neutral-950/80 text-xs text-neutral-200',
                        over ? 'flex' : 'hidden group-hover/file:flex'
                    )}>
                    <Icon className='size-3.5' />
                    Drop or choose {image ? 'an image' : 'a file'}
                </span>
                <input id={id} type='file' accept={spec.accept} className='sr-only' onChange={e => pick(e.target.files?.[0])} />
            </label>
        </div>
    );
}

function formatBytes(n: number) {
    if (n < 1024) return `${n} B`;
    const units = ['KB', 'MB', 'GB'];
    let i = -1;
    while (n >= 1024 && i < units.length - 1) (n /= 1024), i++;
    return `${n.toFixed(n < 10 ? 1 : 0)} ${units[i]}`;
}

// With `debounce` (ms), a pointer drag moves the slider at once but hands its value to the scene only
// once the slider has rested that long, and straight away on release. Without it, every change applies.
function NumberControl({ id, spec, value, onChange, debounce }: { id: string; spec: NumberParam; value: number; onChange: (v: number) => void; debounce?: number }) {
    const step = stepOf(spec);
    const decimals = decimalsOf(spec);
    // While a debounced drag is on, `draft` holds the slider's value; `sent` is the last one applied.
    const [draft, setDraftState] = useState<number>();
    const draftRef = useRef<number>();
    const setDraft = (d: number | undefined) => setDraftState((draftRef.current = d));
    const timer = useRef<number>();
    const sent = useRef(value);
    sent.current = value; // follows outside changes too (reset), so a drag back to it still applies
    useEffect(() => () => clearTimeout(timer.current), []);
    const shown = draft ?? value;
    const clamp = (raw: number) => {
        const clamped = Math.min(spec.max, Math.max(spec.min, raw));
        return spec.kind === 'int' ? Math.round(clamped) : clamped;
    };
    const send = (v: number) => {
        clearTimeout(timer.current);
        if (v !== sent.current) onChange((sent.current = v));
    };
    const commit = (raw: number) => Number.isFinite(raw) && send(clamp(raw));
    const startDrag = () => {
        if (debounce === undefined) return;
        setDraft(value);
        window.addEventListener(
            'pointerup',
            () => {
                const d = draftRef.current;
                setDraft(undefined);
                if (d !== undefined) send(d);
            },
            { once: true }
        );
    };
    const drag = (v: number) => {
        setDraft(v);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => send(v), debounce);
    };
    return (
        <div className='flex flex-col gap-1'>
            <div className='flex -translate-y-px items-center justify-between gap-3'>
                <Label spec={spec} htmlFor={id} />
                <input
                    type='number'
                    aria-label={`${spec.label} value`}
                    value={Number(shown.toFixed(decimals))}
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
                value={shown}
                min={spec.min}
                max={spec.max}
                step={step}
                onPointerDown={startDrag}
                onChange={e => (draft === undefined ? commit(e.target.valueAsNumber) : drag(clamp(e.target.valueAsNumber)))}
                className='param-range'
                style={{ '--fill': (shown - spec.min) / (spec.max - spec.min) } as CSSProperties}
            />
        </div>
    );
}
