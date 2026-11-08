import { Project, L, P } from '@/components/Project';

type RegularImageProps = {
    href: string;
    priority?: boolean;
    /** Invert in dark mode (for light-background diagrams). Default true. */
    invert?: boolean;
    width?: number;
    height?: number;
};

const invertClass = (invert = true) => (invert ? 'h-auto w-full dark:hue-rotate-180 dark:invert' : 'h-auto w-full');

const Regular = ({ href, priority, invert, width = 1000, height = 500 }: RegularImageProps) => (
    <img
        src={href}
        className={invertClass(invert)}
        alt='Project overview image'
        width={width}
        height={height}
        loading={priority ? 'eager' : 'lazy'}
    />
);

const Video = ({ href, invert }: { href: string; invert?: boolean }) => (
    <video src={href} className={invertClass(invert)} width={1000} height={551} autoPlay loop muted playsInline />
);

type CaptionProps = RegularImageProps & { caption: string };

const WithCaption = (props: CaptionProps) => (
    <figure className='my-6'>
        <div className='overflow-hidden rounded-xl'>
            <Regular {...props} />
        </div>
        <figcaption className='mt-2 text-center text-sm text-muted-foreground'>{props.caption}</figcaption>
    </figure>
);

const Blender = <L href='https://www.blender.org/'>Blender</L>;
const LineageDemo = <L href='https://dcascaval.github.io/lineage/'>live demo</L>;
const LineageDocs = <L href='https://github.com/dcascaval/lineage-based-cad-referencing/blob/main/language-docs.md'>documentation</L>;
const ScalaJS = <L href='https://www.scala-js.org/'>Scala.js</L>;
const Grasshopper = <L href='https://www.grasshopper3d.com/'>Grasshopper3D</L>;
const Rhino = <L href='https://www.rhino3d.com/'>Rhino3D</L>;
const Impala = <L href='https://www.food4rhino.com/app/impala'>Impala</L>;
const NBBJ = <L href='https://www.nbbj.com/'>NBBJ</L>;
const AU18 = <L href='https://www.autodesk.com/autodesk-university/class/Cross-Platform-Unitized-Curtain-Wall-2018'>industry talk</L>;
const Nate = <L href='https://www.linkedin.com/in/nate-holland-683ab76a/'>Nate Holland</L>;
const StructureCraft = <L href='https://structurecraft.com/'>StructureCraft</L>;
const Branch = <L href='https://branch3d.com/'>Branch</L>;
const ConceptLite = <L href='https://concept.branch3d.com/'>Branch Concept Lite</L>;

export const projects = (
    <>
        <Project
            title='Branch Concept'
            year='2025–2026'
            description='Real-time Interactive Structural Concept Design.'
            image={<Regular href='/branch-concept.webp' priority={true} invert={false} width={2756} height={760} />}
            link={{ href: 'https://branch3d.com', label: 'Public Beta', kind: 'site' }}>
            <P>
                Branch Concept extends Branch Concept Lite to provide a full-featured structural concept design tool usable to deliver real buildings.
                It offers a dramatically expanded design space, a novel modeling system that meshes smart parametric generation with individual manual
                refinements; detailed structural calculations and sizing using finite-element analysis with introspection into every structural member
                and decision; automatic 2D drawing generation; and comparison tools to evaluate across design alternatives; and novel AI features that
                let users not only have agents manipulate their design, but also use agent-generated code to extend the tool itself.
            </P>
            <P>
                I currently lead the development team. The stack extends beyond Typescript to include WebGPU for high-performance local analysis, and
                maintains a simple Postgres backend for user authentication and design sharing -- but the core still aims to be a snappy, local-first
                app. The project is currently in private alpha with a small group of architects and engineers.
            </P>
        </Project>

        <Project
            title='Branch Concept Lite'
            year='2025'
            description='Real-time Interactive Structural Concept Design.'
            link={{ href: 'https://concept.branch3d.com', label: 'Try It!', kind: 'app' }}
            image={<Video href='/cl.mp4' invert={false} />}>
            <P>
                {ConceptLite} re-envisions what concept-stage structural design can be. The concept design stage is where the highest-leverage
                decisions get made on a building project, but architects are often flying blind. Branch Concept Lite provides high-level structural
                feedback instantly -- you can push and pull on faces of your building and it will regenerate structural framing, recompute optimal
                structural sizing, and estimate embodied carbon instantly. While the building is an approximation, the tool provides a number of
                features to dive in deeper: you can and position individual gridlines, understand structural validity for individual members and bays,
                and dive in to each individual carbon statistic and understand the levers behind the embodied carbon given your design.
            </P>
            <P>
                While on the {Branch} team, I was the architect and lead developer behind the app. I implemented all of the 3D geometry, interactions,
                structural computation, and carbon system in a 2.5 month spike to validate our product thesis for Branch Concept. Written in pure
                Typescript using React Three Fiber, the app runs entirely client-side and local-first: the only feature that uses or needs a server is
                the ability to share designs between users. The project contained a number of interesting challenges necessitates by its performance
                and graphical polish goals --- fast rendering of dynamically-changing geometry, transparent rendering, real-time dynamic outlines and
                soft-shadows, and a custom action system on top of React Three Fiber's events. Branch Concept Lite is entirely free, no login
                required, and maintains a small but loyal following of architects and engineers who, despite its approximate nature, use it to inform
                real-world design direction.
            </P>
        </Project>
        <Project
            title='Branch Detailing'
            year='2023–2024'
            description='Mass-Timber Fabrication Detailing at Scale.'
            link={{ href: 'https://structurecraft.com', label: 'StructureCraft', kind: 'site' }}>
            <P>
                Branch Detailing came from {StructureCraft}'s need to scale their mass-timber fabrication detailing process. StructureCraft operates
                under a unique, vertically-integrated engineer-build model, where they'll both design and fabricate mass-timber buildings. This allows
                for optimized designs that make optimal use of mass-timber products, leading to beautiful and efficient structures. In order to make
                that a reality, they need high-fidelity building models, down to the individual fastener and countersink, to be able to generate
                fabrication-ready drawings and CNC files.
            </P>
            <P>
                Branch Detailing is written in C# as a plug-in into Rhino. During my time at StructureCraft, I was the technical lead on the team and
                contributed major components to its development, including interactive manipulation of dynamically-generated Rhino geometry; a custom
                undo/redo system responding to Rhino's native interactions; algorithms for identifying and auditing differences between unique
                building components; dynamic blocks that allow parametric, reactive relationships to other elements; a high-performance graphics
                pipeline, and query language for filtering and selecting modeled elements. Branch Detailing is now used to generate fabrication models
                for all of StructureCraft's fabrication projects, and has been used to detail over 1M+ square feet of mass-timber construction.
            </P>
        </Project>

        <Project
            title='CAD Referencing'
            year='2022'
            description='Referring to 3D Elements in Parametric Models.'
            link={{
                href: 'https://dcascaval.github.io/lineage-based-cad-referencing-pldi23.pdf',
                label: 'PLDI 2023 paper',
                kind: 'paper',
            }}
            image={<Regular href='/lineage-teaser.webp' priority={true} />}>
            <P>
                Referring to elements in a parametric CAD model is a fundamental primitive that allows designs to be expressed concisely. Existing
                parametric tools allow users to click an element (point, edge, or shape), and when model parameters change, use heuristics to
                determine which element that refers to. While this can work, it is error-prone and breaks in surprising and subtle ways, making it
                difficult to define a design space to explore.
            </P>
            <P>
                This project introduces a referencing system for identifying elements based on the concept of <strong>lineage</strong>, a constructed
                graph of the
                {"model's"} computational history. The lineage graph can be queried to identify elements in a way that is robust to both parameter and
                program edits. This makes the fundamental selection primitive user-defined, robust, and introspectable; bringing us a step closer to
                being able to realize the dream of interleaving manual and parametric modeling.
            </P>
            <P>
                This system is implemented in Scala, using {ScalaJS} to compile it to the web. Check out a {LineageDemo} of the language creating
                parametric models in the browser as well as {LineageDocs} of the language and API.
            </P>
        </Project>
        <Project
            title='Bidirectional Editing'
            year='2021'
            description='Differentiable 3D CAD Programs for Geometry Manipulation.'
            link={{ href: 'https://arxiv.org/pdf/2110.01182.pdf', label: 'EUROGRAPHICS 2022 paper', kind: 'paper' }}
            image={<Regular href='/bench-teaser.webp' />}>
            <P>
                Manipulating parametric CAD programs purely by their parameters can be an arduous ordeal. On models with many parameters, it is
                difficult to tell what effect a parameter change will have on the geometric output, and to express design intent in terms of a{' '}
                {"model's"} parameters.
            </P>
            <P>
                This project offers a <strong>bidirectional interface</strong>, where users can drag vertices on the geometry, and the {"model's"}{' '}
                parameters will update such that the vertex appears in the specified location. As a result, users can interchangably interact with
                both the generated geometry and underlying program, using whichever representation is more convenient for a given edit.
            </P>
            <P>
                Under the hood, the project performs a series of optimizations according to different heuristics -- after all, while it is clear where
                the target vertices should go, there might be many ways to get there, or none. In these cases we aim to get as close as possible,
                offering a range of possible model alternatives for the user to select between in a rapid iteration loop. We are able to solve the
                optimizations quickly and at scale by providing a <strong>domain-specific language</strong> for CAD that is limited to operations that
                can be automatically differentiated. This takes the form of a plugin for {Blender} that exposes a scripting interface inline.
            </P>
        </Project>
        <Project
            title='Impala'
            year='2018'
            description='Parallel, high performance component library for Grasshopper3D.'
            link={{ href: 'https://github.com/dcascaval/Impala', label: 'Code', kind: 'code' }}
            image={<Regular href='/icon_banner_3.png' invert={false} />}>
            <P>
                {Grasshopper} is a visual programming language for creating parametric models embedded in the CAD platform {Rhino}. It works as a
                directed graph of components, each performing an operation, that send trees of data along edges to trigger recomputation.
            </P>
            <P>
                {Impala} dramatically improves the performance of Grasshopper on models that handle large amounts of data. At its core, it provides a
                reimplementation of standard components to run in parallel as a drop-in replacement to the Grasshopper standard library. Impala is
                excellent for processing <strong>point clouds</strong>, <strong>landscape data</strong>, and <strong>physical simulations</strong>.
            </P>
            <P>
                Impala combines this strategy with a few key insights to maximize performance:
                <ul className='list-disc'>
                    <li className='ml-4 mt-2'>
                        <strong>Minimize allocation overhead.</strong> Impala re-implements the basic data tree structure. This allows space to be
                        preallocated, trees to be filled in parallel, and a compact encoding of tree paths.
                    </li>
                    <li className='ml-4 mt-2'>
                        <strong>Restrict type-casts.</strong> Impala assumes a homogenous type of data in a tree, as is nearly always the case in
                        practice. This prevents copies and allows type conversions to happen much more quickly for large data trees.
                    </li>
                    <li className='ml-4 mt-2'>
                        <strong>Algorithmic optimization.</strong> Impala replaces some quadratic implementations in the standard library with custom
                        strategies that have improved parallel complexity.
                    </li>
                </ul>
            </P>
            <P>
                Drop-in replacement of existing components with Impala variants yielded <strong>speedups of 10-20x</strong> relative to the base
                Grasshopper implementation, on a mix of standard and randomly-generated workloads. Greater speedups are seen in adversarial cases, or
                where several Impala components can be chained together. Additionally, using Impala can significantly reduce the memory overhead of a
                Grasshopper script, resulting in smoother overall interactions.
            </P>
        </Project>
        <Project
            title='NBBJ Modeling Tools'
            year='2018'
            description='Constraint-Based Modeling: Panel Designer & Façade Painter.'
            image={<Regular href='/facade-painter-iso-hires.webp' invert={false} />}>
            <P>Rendered view of full-resolution geometry generated by the Facade Painter (above). Under the supervision of {Nate}.</P>
            <P>
                In the design computation team at {NBBJ}, we worked on solutions to aid the design and modeling process of building facades, which are
                often complex and unwieldy to manipulate and iterate on in existing building information modeling pipelines. Our solution allowed
                users to model a module or a set of pattern modules responsively with constraints in Rhino3D and pattern them adaptively and
                parameterically using Grasshopper3D. After the initial design is set, further work exports the geometry and parameters to a
                higher-detail format for processing in Autodesk Revit.
            </P>
            <WithCaption href='/facade-toolkit-3.webp' caption='Prototype user interface' />
            <P>
                In this work, the designer is able to quickly insert and remove constraints, and constraints are responsive and flexible to user
                editing. Our custom implementation allows users to model flexibly and quickly, and immediately see the impact of their changes at a
                building level in an interactive tool.
            </P>
            <WithCaption href='/panel-designer-ui-hires.png' caption='Workflow overview for single Panel Designer workspace' />
            <P>
                In practice, this tool was able to save tens of hours on each project in the early design phase for teams iterating quickly on facade
                curtain wall design compared to modeling traditionally or within Revit directly. This work was presented and demonstrated in an {AU18}{' '}
                at Autodesk University 2018.
            </P>
        </Project>
    </>
);
