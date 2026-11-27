import { useEffect, type ReactNode } from 'react';
import clsx from 'clsx';
import * as ScrollArea from '@radix-ui/react-scroll-area';
import { ChevronLeft, ChevronRight } from 'lucide-react';

type SidePanelProps = {
    side: 'left' | 'right';
    open: boolean;
    setOpen: (open: boolean) => void;
    label: string; // e.g. 'parameters', for the toggle's aria-label
    icon: ReactNode; // toggle icon while closed
    header: ReactNode;
    children: ReactNode;
    width?: string; // Tailwind width class
    beside?: ReactNode; // a 32px button fixed next to the toggle, on the outer (screen-edge) side, e.g. home
};

// A corner toggle button plus a floating translucent panel that slides in from its side. The button
// stays fixed; the open panel fills the corner around it, so it reads as the header's close icon. The
// panel lives outside the r3f Canvas container, so pointer and wheel events on it never reach
// OrbitControls; when closed it is pointer-transparent and inert.
export function SidePanel({ side, open, setOpen, label, icon, header, children, width = 'w-72', beside }: SidePanelProps) {
    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open, setOpen]);

    const left = side === 'left';
    return (
        <>
            <div className={clsx('fixed top-3 z-20 flex gap-1', left ? 'left-3' : 'right-3 flex-row-reverse')}>
{beside}
                <button
                    type='button'
                    aria-label={`${open ? 'Close' : 'Open'} ${label}`}
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                    className='grid size-8 place-items-center rounded-full text-neutral-400 hover:bg-white/10 hover:text-neutral-100'>
                    {open ? left ? <ChevronLeft className='size-4' /> : <ChevronRight className='size-4' /> : icon}
                </button>
            </div>

            <aside
                aria-hidden={!open}
                // `inert` keeps the hidden panel out of the tab order (React 18 has no typed prop).
                {...(!open && { inert: '' })}
                className={clsx(
                    'fixed top-1.5 z-10 flex max-h-[calc(100dvh-0.75rem)] max-w-[calc(100vw-0.75rem)] flex-col overflow-hidden rounded-xl border border-white/5 bg-neutral-900/70 text-neutral-200 shadow-2xl shadow-black/40 backdrop-blur-md',
                    'transition-[transform,opacity] duration-200 ease-out motion-reduce:transition-opacity',
                    width,
                    left ? 'left-1.5' : 'right-1.5',
                    open ? 'translate-x-0 opacity-100' : clsx('pointer-events-none opacity-0', left ? '-translate-x-[calc(100%+1rem)]' : 'translate-x-[calc(100%+1rem)]')
                )}>
                {/* Padding clears the toggle (and `beside`) buttons; a 24px first line centres on their icons. */}
                <header
                    className={clsx(
                        'flex shrink-0 items-start justify-between gap-2 py-[9px]',
                        left ? (beside ? 'pl-[76px] pr-4' : 'pl-10 pr-4') : beside ? 'pl-4 pr-[76px]' : 'pl-4 pr-10'
                    )}>
                    {header}
                </header>

                <ScrollArea.Root type='hover' scrollHideDelay={400} className='relative flex min-h-0 flex-initial flex-col overflow-hidden'>
                    <ScrollArea.Viewport className='min-h-0 flex-initial w-full overscroll-contain px-4 py-3 [&>div]:!block'>{children}</ScrollArea.Viewport>
                    <ScrollArea.Scrollbar
                        orientation='vertical'
                        className='flex w-2.5 touch-none select-none p-0.5 transition-opacity duration-150 ease-out data-[state=hidden]:opacity-0 data-[state=visible]:opacity-100'>
                        <ScrollArea.Thumb className='relative flex-1 rounded-full bg-white/20 transition-colors duration-150 hover:bg-white/35 active:bg-white/45' />
                    </ScrollArea.Scrollbar>
                </ScrollArea.Root>
            </aside>
        </>
    );
}
