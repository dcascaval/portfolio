import { useCallback, useMemo, useState } from 'react';

// Declarative parameter schema for an art scene. Declare it at module level with
// `defineParams([...])` so keys and select options keep their literal types:
//
//   const schema = defineParams([
//       { key: 'count', label: 'Count', kind: 'int', min: 1, max: 500, default: 100, tooltip: 'Number of cells' },
//       { key: 'mode', label: 'Mode', kind: 'select', options: ['grid', 'hex'], default: 'grid' },
//   ]);
//   const params = useParams(schema);   // params.values.count: number, params.values.mode: 'grid' | 'hex'
//   <ArtScene params={params}>...</ArtScene>

type BaseParam<K extends string> = { key: K; label: string; tooltip?: string };

export type NumberParam<K extends string = string> = BaseParam<K> & {
    kind: 'number' | 'int';
    min: number;
    max: number;
    default: number;
};
export type BoolParam<K extends string = string> = BaseParam<K> & { kind: 'bool'; default: boolean };
export type SelectOption = string | { value: string; label: string };
export type SelectParam<K extends string = string> = BaseParam<K> & {
    kind: 'select';
    options: readonly SelectOption[];
    default: string;
};
export type ColorParam<K extends string = string> = BaseParam<K> & { kind: 'color'; default: string }; // '#rrggbb'

export type ParamSpec = NumberParam | BoolParam | SelectParam | ColorParam;
export type ParamValue = number | boolean | string;

type OptionValue<O> = O extends string ? O : O extends { value: infer V } ? V : never;
type ValueOf<P> = P extends { kind: 'number' | 'int' }
    ? number
    : P extends { kind: 'bool' }
      ? boolean
      : P extends { kind: 'select'; options: readonly (infer O)[] }
        ? OptionValue<O>
        : string;

export type ParamValues<S extends readonly ParamSpec[]> = { [P in S[number] as P['key']]: ValueOf<P> };

export function defineParams<const S extends readonly ParamSpec[]>(schema: S): S {
    return schema;
}

export type ParamsState<S extends readonly ParamSpec[] = readonly ParamSpec[]> = {
    schema: S;
    values: ParamValues<S>;
    set<K extends keyof ParamValues<S>>(key: K, value: ParamValues<S>[K]): void;
    reset(): void;
};

// Loosely-typed view used by the panel.
export type AnyParams = {
    schema: readonly ParamSpec[];
    values: Record<string, ParamValue>;
    set(key: string, value: ParamValue): void;
    reset(): void;
};

export function defaultValues<S extends readonly ParamSpec[]>(schema: S): ParamValues<S> {
    return Object.fromEntries(schema.map(p => [p.key, p.default])) as ParamValues<S>;
}

export function useParams<const S extends readonly ParamSpec[]>(schema: S): ParamsState<S> {
    const [values, setValues] = useState(() => defaultValues(schema));
    const set = useCallback((key: PropertyKey, value: unknown) => setValues(v => ({ ...v, [key]: value })), []);
    const reset = useCallback(() => setValues(defaultValues(schema)), [schema]);
    return useMemo(() => ({ schema, values, set, reset }) as ParamsState<S>, [schema, values, set, reset]);
}

// Ints step by 1. Continuous sliders get the power of ten at about 1/1000 of the range (0–1 → 0.001,
// 0–0.01 → 0.00001), fine enough that dragging feels continuous; the readout shows that many decimals.
export function stepOf(p: NumberParam): number {
    return p.kind === 'int' ? 1 : 10 ** Math.floor(Math.log10((p.max - p.min) / 1000));
}

export function decimalsOf(p: NumberParam): number {
    return Math.max(0, Math.round(-Math.log10(stepOf(p))));
}

export function optionValue(o: SelectOption) {
    return typeof o === 'string' ? o : o.value;
}

export function optionLabel(o: SelectOption) {
    return typeof o === 'string' ? o : o.label;
}
