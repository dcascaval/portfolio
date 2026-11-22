import { expect, test } from 'bun:test';
import { averageByte, hslToRgb } from './color';

test('HSL with hue 0 runs black → dusky pink → white', () => {
    expect(hslToRgb(0, 0.25, 0)).toEqual([0, 0, 0]);
    expect(hslToRgb(0, 0.25, 0.5)).toEqual([159, 96, 96]);
    expect(hslToRgb(0, 0.25, 1)).toEqual([255, 255, 255]);
    expect(hslToRgb(0, 0, 0.3)).toEqual([76, 76, 76]); // 76.5 → even
    expect(hslToRgb(1 / 3, 1, 0.5)).toEqual([0, 255, 0]);
});

test('colour average rounds half to even', () => {
    expect(averageByte(1, 2)).toBe(2);
    expect(averageByte(2, 3)).toBe(2);
    expect(averageByte(10, 20)).toBe(15);
});
