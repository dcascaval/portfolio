import { House } from 'lucide-react';
import { linkTo } from '@/navigate';

// Back to the home page's Art tab. Sits beside the parameter panel toggle.
export function HomeButton() {
    return (
        <a
            href='/art'
            aria-label='Home'
            onClick={linkTo('/art')}
            className='grid size-8 place-items-center rounded-full text-neutral-400 hover:bg-white/10 hover:text-neutral-100'>
            <House className='size-4' />
        </a>
    );
}
