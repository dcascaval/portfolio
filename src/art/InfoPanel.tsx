import { useState } from 'react';
import { Info } from 'lucide-react';
import type { ArtInfo } from './meta';
import { SidePanel } from './SidePanel';

// Right-hand panel with the scene's title, subtitle and write-up. Open by default except on narrow
// screens. Scenes mount only after hydration (see ArtPage), so reading the viewport here is safe.
export function InfoPanel({ title, description, info }: { title?: string; description?: string; info?: ArtInfo }) {
    const [open, setOpen] = useState(() => window.matchMedia('(min-width: 640px)').matches);

    return (
        <SidePanel
            side='right'
            open={open}
            setOpen={setOpen}
            label='info'
            width='w-80'
            icon={<Info className='size-4' />}
            header={
                <div className='min-w-0 pb-0.5'>
                    {title && <h1 className='text-sm font-medium leading-6 text-neutral-100'>{title}</h1>}
                    {description && <p className='text-xs text-neutral-400'>{description}</p>}
                </div>
            }>
            <div className='flex flex-col gap-3 text-xs leading-relaxed text-neutral-300'>
                {info?.map((block, i) =>
                    typeof block === 'string' ? (
                        <p key={i}>{block}</p>
                    ) : (
                        <pre
                            key={i}
                            className='overflow-x-auto rounded-md border border-white/10 bg-black/30 px-3 py-2 font-mono text-[11px] leading-snug text-neutral-300'>
                            <code>{block.code}</code>
                        </pre>
                    )
                )}
            </div>
        </SidePanel>
    );
}
