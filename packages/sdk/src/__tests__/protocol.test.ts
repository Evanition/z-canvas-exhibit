import { describe, expect, it, afterEach, vi } from 'vitest';
import { attachInputBridge, attachInputListeners } from '../input.js';
import {
  InfiniteCanvas,
  WebGPUUnsupportedError,
} from '../index.js';
import {
  KEY_MOD_ALT,
  KEY_MOD_CTRL,
  KEY_MOD_META,
  KEY_MOD_SHIFT,
  METRIC_EUCLIDEAN,
  METRIC_HYPERBOLIC,
  METRIC_NIL,
  NODE_FLAG_INTERACTIVE,
  NODE_FLAG_PORTAL,
  NODE_FLAG_VISIBLE,
  NODE_PORTAL_ID_MASK,
  NODE_PORTAL_ID_SHIFT,
  NODE_KIND_CA_RULE110,
  NODE_KIND_CATOPTRIC_CONE,
  NODE_KIND_CATOPTRIC_CYLINDER,
  NODE_KIND_DROSTE_CONFORMAL,
  NODE_KIND_FLUID_RAYTRACE,
  NODE_KIND_HOPF_MANIFOLD,
  NODE_KIND_HYPER_SLICE_4D,
  NODE_KIND_LOOKING_GLASS,
  NODE_KIND_LOOP_BLINN_BEZIER,
  NODE_KIND_MOIRE_RETICLE,
  NODE_KIND_OSCILLOSCOPE,
  NODE_KIND_SDF_PORTAL,
  NODE_KIND_SHIFT,
  NODE_KIND_STANDARD,
  OP_ADD_LINE,
  OP_ADD_NODE,
  OP_ADD_PROCEDURAL,
  OP_CLEAR_GROUP,
  OP_DESTROY,
  OP_FLY_TO,
  OP_KEY_STEP,
  OP_POINTER_DOWN,
  OP_POINTER_MOVE,
  OP_POINTER_UP,
  OP_RESIZE,
  OP_SET_FX,
  OP_SET_ORBIT,
  OP_SET_PORTAL_ROOM,
  OP_SET_REDUCED_MOTION,
  OP_SET_SCATTER,
  OP_SET_THEME,
  OP_TRIGGER_PULSE,
  OP_WHEEL,
  PROCEDURAL_KIND_CLIFFORD_TORUS,
  PROCEDURAL_KIND_CONICAL_ANAMORPH,
  PROCEDURAL_KIND_CYLINDRICAL_ANAMORPH,
  PROCEDURAL_KIND_HAT_MONOTILE,
  PROCEDURAL_KIND_HILBERT,
  PROCEDURAL_KIND_HOPF_FIBRATION,
  PROCEDURAL_KIND_LORENZ,
  PROCEDURAL_KIND_POLYTOPE_24CELL,
  PROCEDURAL_KIND_SPHERICAL_ANAMORPH,
  PROCEDURAL_KIND_THOMAS,
  decodeCommandPacket,
  decodeTextBuffer,
  encodeAddLinePacket,
  encodeAddNodePacket,
  encodeAddProcedural,
  encodeClearGroup,
  encodeDestroyPacket,
  encodeFlyToPacket,
  encodeKeyStepPacket,
  encodePointerDownPacket,
  encodePointerMovePacket,
  encodePointerUpPacket,
  encodeResizePacket,
  encodeSetFx,
  encodeSetOrbit,
  encodeSetPortalRoom,
  encodeSetReducedMotionPacket,
  encodeSetScatterPacket,
  encodeSetTheme,
  encodeTextBuffer,
  encodeTriggerPulse,
  encodeWheelPacket,
  parseColor,
  shaderKindToBits,
  textModeToCode,
} from '../protocol.js';

describe('parseColor', () => {
  it('parses [r, g, b, a] tuples and clamps out-of-range values', () => {
    expect(parseColor([0.25, 0.5, 0.75, 1])).toEqual([0.25, 0.5, 0.75, 1]);
    expect(parseColor([-0.5, 1.5, 0.5, 2])).toEqual([0, 1, 0.5, 1]);
  });

  it('parses CSS hex #rgb, #rgba, #rrggbb, and #rrggbbaa', () => {
    expect(parseColor('#f08')).toEqual([1, 0, 0x88 / 255, 1]);
    expect(parseColor('#f08c')).toEqual([1, 0, 0x88 / 255, 0xcc / 255]);
    expect(parseColor('#1a2b3c')).toEqual([0x1a / 255, 0x2b / 255, 0x3c / 255, 1]);
    expect(parseColor('#1a2b3c80')).toEqual([0x1a / 255, 0x2b / 255, 0x3c / 255, 0x80 / 255]);
  });

  it('parses CSS rgb(...) and rgba(...) formats', () => {
    expect(parseColor('rgb(255, 0, 128)')).toEqual([1, 0, 128 / 255, 1]);
    expect(parseColor('rgba(51, 102, 153, 0.5)')).toEqual([51 / 255, 102 / 255, 153 / 255, 0.5]);
    expect(parseColor('rgb(100% 50% 0% / 25%)')).toEqual([1, 0.5, 0, 0.25]);
    expect(parseColor('transparent')).toEqual([0, 0, 0, 0]);
  });

  it('throws on invalid color strings', () => {
    expect(() => parseColor('#12345')).toThrow();
    expect(() => parseColor('not-a-color')).toThrow();
  });
});

describe('protocol binary command packet round-trip (all 12 opcodes)', () => {
  it('round-trips OP_RESIZE (1)', () => {
    const buf = encodeResizePacket(1440, 900, 2);
    expect(decodeCommandPacket(buf)).toEqual({
      op: OP_RESIZE,
      width: 1440,
      height: 900,
      dpr: 2,
    });
  });

  it('round-trips OP_WHEEL (2)', () => {
    const buf = encodeWheelPacket(-12.5, 120.25, 0, true, 412, 308);
    expect(decodeCommandPacket(buf)).toEqual({
      op: OP_WHEEL,
      deltaX: -12.5,
      deltaY: 120.25,
      deltaZ: 0,
      ctrlOrMeta: 1,
      clientX: 412,
      clientY: 308,
    });
  });

  it('round-trips OP_POINTER_MOVE (3)', () => {
    const buf = encodePointerMovePacket(512.5, 256.25, 1);
    expect(decodeCommandPacket(buf)).toEqual({
      op: OP_POINTER_MOVE,
      x: 512.5,
      y: 256.25,
      buttons: 1,
    });
  });

  it('round-trips OP_POINTER_DOWN (4) and OP_POINTER_UP (5)', () => {
    const down = encodePointerDownPacket(100, 200, 0, 1);
    expect(decodeCommandPacket(down)).toEqual({
      op: OP_POINTER_DOWN,
      x: 100,
      y: 200,
      button: 0,
      buttons: 1,
    });

    const up = encodePointerUpPacket(100, 200, 0, 0);
    expect(decodeCommandPacket(up)).toEqual({
      op: OP_POINTER_UP,
      x: 100,
      y: 200,
      button: 0,
      buttons: 0,
    });
  });

  it('round-trips OP_KEY_STEP (6)', () => {
    const buf = encodeKeyStepPacket(0, -1, 1, 5);
    expect(decodeCommandPacket(buf)).toEqual({
      op: OP_KEY_STEP,
      dx: 0,
      dy: -1,
      dz: 1,
      modifiers: 5,
    });
  });

  it('round-trips OP_ADD_NODE (7) with exact u32_bits preservation', () => {
    // High-bit u32 values (e.g. 0x8000_0042, 0xffff_fffe) would corrupt under float cast,
    // so shared Float32Array/Uint32Array u32_bits encoding must preserve all 32 bits.
    const id = 0x8000_0042;
    const chamberId = 0xdead_beef;
    const buf = encodeAddNodePacket(id, {
      x: -120.5,
      y: 64.25,
      z: -4500,
      width: 320,
      height: 180,
      rotation: 0.5,
      color: '#ff8040cc',
      cornerRadius: 12,
      borderWidth: 2,
      chamberId,
      interactive: true,
      visible: true,
    });

    expect(buf.byteLength).toBe(64);
    const decoded = decodeCommandPacket(buf);
    expect(decoded.op).toBe(OP_ADD_NODE);
    if (decoded.op === OP_ADD_NODE) {
      expect(decoded.id).toBe(id);
      expect(decoded.x).toBeCloseTo(-120.5);
      expect(decoded.y).toBeCloseTo(64.25);
      expect(decoded.z).toBeCloseTo(-4500);
      expect(decoded.width).toBe(320);
      expect(decoded.height).toBe(180);
      expect(decoded.rotation).toBeCloseTo(0.5);
      expect(decoded.color[0]).toBeCloseTo(1, 5);
      expect(decoded.color[1]).toBeCloseTo(0x80 / 255, 5);
      expect(decoded.color[2]).toBeCloseTo(0x40 / 255, 5);
      expect(decoded.color[3]).toBeCloseTo(0xcc / 255, 5);
      expect(decoded.cornerRadius).toBe(12);
      expect(decoded.borderWidth).toBe(2);
      expect(decoded.chamberId).toBe(chamberId);
      expect(decoded.flags).toBe(NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE);
    }
  });

  it('round-trips OP_ADD_LINE (8) with exact u32_bits preservation', () => {
    const id = 0xcafe_babe;
    const groupId = 0x7fff_ffff;
    const buf = encodeAddLinePacket(id, {
      x0: -10,
      y0: 20,
      z0: -100,
      x1: 30,
      y1: -40,
      z1: -300,
      thickness: 2.5,
      color: 'rgba(255, 128, 0, 0.75)',
      focalZ: -200,
      scatterDz: 45.5,
      groupId,
    });

    expect(buf.byteLength).toBe(64);
    const decoded = decodeCommandPacket(buf);
    expect(decoded.op).toBe(OP_ADD_LINE);
    if (decoded.op === OP_ADD_LINE) {
      expect(decoded.id).toBe(id);
      expect(decoded.x0).toBe(-10);
      expect(decoded.y0).toBe(20);
      expect(decoded.z0).toBe(-100);
      expect(decoded.x1).toBe(30);
      expect(decoded.y1).toBe(-40);
      expect(decoded.z1).toBe(-300);
      expect(decoded.thickness).toBe(2.5);
      expect(decoded.color[0]).toBeCloseTo(1, 5);
      expect(decoded.color[1]).toBeCloseTo(128 / 255, 5);
      expect(decoded.color[2]).toBeCloseTo(0, 5);
      expect(decoded.color[3]).toBeCloseTo(0.75, 5);
      expect(decoded.focalZ).toBe(-200);
      expect(decoded.scatterDz).toBe(45.5);
      expect(decoded.groupId).toBe(groupId);
    }
  });

  it('round-trips OP_SET_SCATTER (9), OP_FLY_TO (10), OP_SET_REDUCED_MOTION (11), OP_DESTROY (12)', () => {
    expect(decodeCommandPacket(encodeSetScatterPacket(0.75))).toEqual({
      op: OP_SET_SCATTER,
      strength: 0.75,
    });

    expect(decodeCommandPacket(encodeFlyToPacket(10, -20, -3000, 800))).toEqual({
      op: OP_FLY_TO,
      x: 10,
      y: -20,
      z: -3000,
      durationMs: 800,
    });

    expect(decodeCommandPacket(encodeSetReducedMotionPacket(true))).toEqual({
      op: OP_SET_REDUCED_MOTION,
      enabled: true,
    });
    expect(decodeCommandPacket(encodeSetReducedMotionPacket(false))).toEqual({
      op: OP_SET_REDUCED_MOTION,
      enabled: false,
    });

    expect(decodeCommandPacket(encodeDestroyPacket())).toEqual({
      op: OP_DESTROY,
    });
  });

  it('packs shaderKind into flags bits 4..7 in OP_ADD_NODE', () => {
    const cases: Array<[Parameters<typeof encodeAddNodePacket>[1]['shaderKind'], number]> = [
      [undefined, NODE_KIND_STANDARD],
      ['standard', NODE_KIND_STANDARD],
      ['ca-rule110', NODE_KIND_CA_RULE110],
      ['sdf-portal', NODE_KIND_SDF_PORTAL],
      ['oscilloscope', NODE_KIND_OSCILLOSCOPE],
      ['moire-reticle', NODE_KIND_MOIRE_RETICLE],
      ['catoptric-cylinder', NODE_KIND_CATOPTRIC_CYLINDER],
      ['catoptric-cone', NODE_KIND_CATOPTRIC_CONE],
      ['hyper-slice-4d', NODE_KIND_HYPER_SLICE_4D],
      ['hopf-manifold', NODE_KIND_HOPF_MANIFOLD],
      ['droste-conformal', NODE_KIND_DROSTE_CONFORMAL],
      ['loop-blinn-bezier', NODE_KIND_LOOP_BLINN_BEZIER],
      ['looking-glass', NODE_KIND_LOOKING_GLASS],
      ['fluid-raytrace', NODE_KIND_FLUID_RAYTRACE],
    ];

    for (const [shaderKind, expectedBits] of cases) {
      expect(shaderKindToBits(shaderKind)).toBe(expectedBits);
      const buf = encodeAddNodePacket(7, {
        x: 0,
        y: 0,
        z: -500,
        width: 100,
        height: 100,
        shaderKind,
      });
      const decoded = decodeCommandPacket(buf);
      expect(decoded.op).toBe(OP_ADD_NODE);
      if (decoded.op === OP_ADD_NODE) {
        expect((decoded.flags >>> NODE_KIND_SHIFT) & 0xf).toBe(expectedBits);
        expect(decoded.flags & (NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE)).toBe(
          NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE
        );
      }
    }
  });

  it('round-trips OP_TRIGGER_PULSE (13), OP_SET_FX (14), and OP_ADD_PROCEDURAL (15)', () => {
    expect(decodeCommandPacket(encodeTriggerPulse())).toEqual({
      op: OP_TRIGGER_PULSE,
      useCustomZ: 0,
      customZ: 0,
    });
    expect(decodeCommandPacket(encodeTriggerPulse(-4200.5))).toEqual({
      op: OP_TRIGGER_PULSE,
      useCustomZ: 1,
      customZ: -4200.5,
    });

    const decodedFx = decodeCommandPacket(
      encodeSetFx({
        vortexEnabled: true,
        chromaticStrength: 1.25,
        warpStrength: 0.9,
        metricMode: 'hyperbolic',
      })
    );
    expect(decodedFx.op).toBe(OP_SET_FX);
    if (decodedFx.op === OP_SET_FX) {
      expect(decodedFx.vortexEnabled).toBe(1);
      expect(decodedFx.chromaticStrength).toBe(1.25);
      expect(decodedFx.warpStrength).toBeCloseTo(0.9, 5);
      expect(decodedFx.metricMode).toBe(METRIC_HYPERBOLIC);
    }

    expect(decodeCommandPacket(encodeSetFx({ vortexEnabled: false }))).toEqual({
      op: OP_SET_FX,
      vortexEnabled: 0,
      chromaticStrength: -1,
      warpStrength: -1,
      metricMode: -1,
    });

    expect(decodeCommandPacket(encodeSetFx({ metricMode: 'euclidean' }))).toEqual({
      op: OP_SET_FX,
      vortexEnabled: -1,
      chromaticStrength: -1,
      warpStrength: -1,
      metricMode: METRIC_EUCLIDEAN,
    });

    expect(decodeCommandPacket(encodeSetFx({ metricMode: 'nil' }))).toEqual({
      op: OP_SET_FX,
      vortexEnabled: -1,
      chromaticStrength: -1,
      warpStrength: -1,
      metricMode: METRIC_NIL,
    });

    const procBuf = encodeAddProcedural(0x9000_0001, {
      kind: 'thomas',
      x: 12.5,
      y: -24,
      z: -3500,
      scale: 220,
      detail: 1200,
      thickness: 1.75,
      color: '#00ffd5cc',
      focalZ: -3400,
      scatterDz: 35,
      groupId: 0xabcd_ef01,
    });
    expect(procBuf.byteLength).toBe(64);
    const decodedProc = decodeCommandPacket(procBuf);
    expect(decodedProc.op).toBe(OP_ADD_PROCEDURAL);
    if (decodedProc.op === OP_ADD_PROCEDURAL) {
      expect(decodedProc.id).toBe(0x9000_0001);
      expect(decodedProc.kind).toBe(PROCEDURAL_KIND_THOMAS);
      expect(decodedProc.x).toBe(12.5);
      expect(decodedProc.y).toBe(-24);
      expect(decodedProc.z).toBe(-3500);
      expect(decodedProc.scale).toBe(220);
      expect(decodedProc.detail).toBe(1200);
      expect(decodedProc.thickness).toBe(1.75);
      expect(decodedProc.color[0]).toBeCloseTo(0, 5);
      expect(decodedProc.color[1]).toBeCloseTo(1, 5);
      expect(decodedProc.color[2]).toBeCloseTo(0xd5 / 255, 5);
      expect(decodedProc.color[3]).toBeCloseTo(0xcc / 255, 5);
      expect(decodedProc.focalZ).toBe(-3400);
      expect(decodedProc.scatterDz).toBe(35);
      expect(decodedProc.groupId).toBe(0xabcd_ef01);
    }

    const lorenz = decodeCommandPacket(
      encodeAddProcedural(2, { kind: 'lorenz', x: 0, y: 0, z: 0 })
    );
    expect(lorenz.op === OP_ADD_PROCEDURAL && lorenz.kind).toBe(PROCEDURAL_KIND_LORENZ);

    const hilbert = decodeCommandPacket(
      encodeAddProcedural(3, { kind: 'hilbert', x: 0, y: 0, z: 0 })
    );
    expect(hilbert.op === OP_ADD_PROCEDURAL && hilbert.kind).toBe(PROCEDURAL_KIND_HILBERT);

    const cyl = decodeCommandPacket(
      encodeAddProcedural(4, {
        kind: 'cylindrical-anamorph',
        x: 10,
        y: 20,
        z: -500,
        scale: 160,
        detail: 8,
      })
    );
    expect(cyl.op === OP_ADD_PROCEDURAL && cyl.kind).toBe(PROCEDURAL_KIND_CYLINDRICAL_ANAMORPH);

    const cone = decodeCommandPacket(
      encodeAddProcedural(5, {
        kind: 'conical-anamorph',
        x: -10,
        y: 0,
        z: -2000,
        scale: 200,
        detail: 10,
      })
    );
    expect(cone.op === OP_ADD_PROCEDURAL && cone.kind).toBe(PROCEDURAL_KIND_CONICAL_ANAMORPH);

    const sphere = decodeCommandPacket(
      encodeAddProcedural(6, {
        kind: 'spherical-anamorph',
        x: 0,
        y: -15,
        z: -4200,
        scale: 180,
      })
    );
    expect(sphere.op === OP_ADD_PROCEDURAL && sphere.kind).toBe(PROCEDURAL_KIND_SPHERICAL_ANAMORPH);

    const cell24 = decodeCommandPacket(
      encodeAddProcedural(7, {
        kind: 'polytope-24cell',
        x: 0,
        y: 0,
        z: -5600,
        scale: 220,
      })
    );
    expect(cell24.op === OP_ADD_PROCEDURAL && cell24.kind).toBe(PROCEDURAL_KIND_POLYTOPE_24CELL);

    const hopf = decodeCommandPacket(
      encodeAddProcedural(8, {
        kind: 'hopf-fibration',
        x: 0,
        y: 0,
        z: -5600,
        scale: 240,
      })
    );
    expect(hopf.op === OP_ADD_PROCEDURAL && hopf.kind).toBe(PROCEDURAL_KIND_HOPF_FIBRATION);

    const clifford = decodeCommandPacket(
      encodeAddProcedural(9, {
        kind: 'clifford-torus',
        x: 0,
        y: 0,
        z: -5600,
        scale: 200,
      })
    );
    expect(clifford.op === OP_ADD_PROCEDURAL && clifford.kind).toBe(PROCEDURAL_KIND_CLIFFORD_TORUS);

    const hat = decodeCommandPacket(
      encodeAddProcedural(10, {
        kind: 'hat-monotile',
        x: 0,
        y: 0,
        z: -6200,
        scale: 240,
        detail: 2,
      })
    );
    expect(hat.op === OP_ADD_PROCEDURAL && hat.kind).toBe(PROCEDURAL_KIND_HAT_MONOTILE);
  });

  it('packs NODE_FLAG_PORTAL and round-trips OP_SET_THEME (16)', () => {
    const portalNode = decodeCommandPacket(
      encodeAddNodePacket(12, {
        x: 0,
        y: 0,
        z: -4200,
        width: 240,
        height: 180,
        portal: true,
      })
    );
    expect(portalNode.op).toBe(OP_ADD_NODE);
    if (portalNode.op === OP_ADD_NODE) {
      expect(portalNode.flags & NODE_FLAG_PORTAL).toBe(NODE_FLAG_PORTAL);
      expect((portalNode.flags & NODE_PORTAL_ID_MASK) >>> NODE_PORTAL_ID_SHIFT).toBe(1);
      expect(portalNode.flags & (NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE)).toBe(
        NODE_FLAG_VISIBLE | NODE_FLAG_INTERACTIVE
      );
    }

    const portalRoom5 = decodeCommandPacket(
      encodeAddNodePacket(14, {
        x: 0,
        y: 0,
        z: -4200,
        width: 240,
        height: 180,
        portal: true,
        portalId: 5,
      })
    );
    expect(portalRoom5.op).toBe(OP_ADD_NODE);
    if (portalRoom5.op === OP_ADD_NODE) {
      expect(portalRoom5.flags & NODE_FLAG_PORTAL).toBe(NODE_FLAG_PORTAL);
      expect((portalRoom5.flags & NODE_PORTAL_ID_MASK) >>> NODE_PORTAL_ID_SHIFT).toBe(5);
    }

    const nonPortal = decodeCommandPacket(
      encodeAddNodePacket(13, { x: 0, y: 0, z: 0, width: 10, height: 10, portalId: 4 })
    );
    expect(nonPortal.op === OP_ADD_NODE && (nonPortal.flags & NODE_FLAG_PORTAL)).toBe(0);
    expect(nonPortal.op === OP_ADD_NODE && (nonPortal.flags & NODE_PORTAL_ID_MASK)).toBe(0);

    const paperTheme = decodeCommandPacket(encodeSetTheme('paper'));
    expect(paperTheme.op).toBe(OP_SET_THEME);
    if (paperTheme.op === OP_SET_THEME) {
      expect(paperTheme.inverted).toBe(0);
      expect(paperTheme.background[0]).toBeCloseTo(0xf2 / 255, 5);
      expect(paperTheme.background[1]).toBeCloseTo(0xef / 255, 5);
      expect(paperTheme.background[2]).toBeCloseTo(0xe9 / 255, 5);
      expect(paperTheme.background[3]).toBeCloseTo(1, 5);
    }

    const phosphorTheme = decodeCommandPacket(encodeSetTheme('phosphor'));
    expect(phosphorTheme.op).toBe(OP_SET_THEME);
    if (phosphorTheme.op === OP_SET_THEME) {
      expect(phosphorTheme.inverted).toBe(1);
      expect(phosphorTheme.background[0]).toBeCloseTo(0x07 / 255, 5);
      expect(phosphorTheme.background[1]).toBeCloseTo(0x09 / 255, 5);
      expect(phosphorTheme.background[2]).toBeCloseTo(0x0d / 255, 5);
      expect(phosphorTheme.background[3]).toBeCloseTo(1, 5);
    }

    const customTheme = decodeCommandPacket(encodeSetTheme('phosphor', [0.1, 0.2, 0.3, 1]));
    expect(customTheme.op).toBe(OP_SET_THEME);
    if (customTheme.op === OP_SET_THEME) {
      expect(customTheme.inverted).toBe(1);
      expect(customTheme.background[0]).toBeCloseTo(0.1, 5);
      expect(customTheme.background[1]).toBeCloseTo(0.2, 5);
      expect(customTheme.background[2]).toBeCloseTo(0.3, 5);
      expect(customTheme.background[3]).toBe(1);
    }
  });

  it('round-trips OP_SET_ORBIT (17) including NaN unchanged slots', () => {
    const orbitBuf = encodeSetOrbit(0.45, -0.25, -4200, 0.85);
    expect(orbitBuf.byteLength).toBe(20);
    const decoded = decodeCommandPacket(orbitBuf);
    expect(decoded.op).toBe(OP_SET_ORBIT);
    if (decoded.op === OP_SET_ORBIT) {
      expect(decoded.yaw).toBeCloseTo(0.45, 5);
      expect(decoded.pitch).toBeCloseTo(-0.25, 5);
      expect(decoded.focusZ).toBe(-4200);
      expect(decoded.isolationStrength).toBeCloseTo(0.85, 5);
    }

    const partial = decodeCommandPacket(encodeSetOrbit(Number.NaN, Number.NaN, -1050, 0));
    expect(partial.op).toBe(OP_SET_ORBIT);
    if (partial.op === OP_SET_ORBIT) {
      expect(Number.isNaN(partial.yaw)).toBe(true);
      expect(Number.isNaN(partial.pitch)).toBe(true);
      expect(partial.focusZ).toBe(-1050);
      expect(partial.isolationStrength).toBe(0);
    }
  });

  it('round-trips OP_SET_PORTAL_ROOM (18) and OP_CLEAR_GROUP (19)', () => {
    const enterRoom = encodeSetPortalRoom(4, 0.85);
    expect(enterRoom.byteLength).toBe(12);
    const decodedRoom = decodeCommandPacket(enterRoom);
    expect(decodedRoom.op).toBe(OP_SET_PORTAL_ROOM);
    if (decodedRoom.op === OP_SET_PORTAL_ROOM) {
      expect(decodedRoom.roomId).toBe(4);
      expect(decodedRoom.roomFade).toBeCloseTo(0.85, 5);
    }

    const exitRoom = decodeCommandPacket(encodeSetPortalRoom(0));
    expect(exitRoom).toEqual({
      op: OP_SET_PORTAL_ROOM,
      roomId: 0,
      roomFade: 1.0,
    });

    const clearGroupBuf = encodeClearGroup(0x8000_0099);
    expect(clearGroupBuf.byteLength).toBe(8);
    expect(decodeCommandPacket(clearGroupBuf)).toEqual({
      op: OP_CLEAR_GROUP,
      groupId: 0x8000_0099,
    });
  });
});

describe('addText UTF-8 buffer encoding', () => {
  it('encodes and decodes ASCII and multi-byte UTF-8 into standalone ArrayBuffer', () => {
    const sample = 'CHAMBER 04 // Z = -4800 · ∞';
    const buf = encodeTextBuffer(sample);
    expect(buf).toBeInstanceOf(ArrayBuffer);
    expect(buf.byteLength).toBeGreaterThan(sample.length);
    expect(decodeTextBuffer(buf)).toBe(sample);
    expect(textModeToCode('anamorphic-stroke')).toBe(0);
    expect(textModeToCode('bitpack-u32')).toBe(1);
  });
});

describe('WebGPUUnsupportedError fallback check', () => {
  const originalNavigator = globalThis.navigator;
  const originalWorker = globalThis.Worker;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'navigator', {
      value: originalNavigator,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'Worker', {
      value: originalWorker,
      configurable: true,
      writable: true,
    });
  });

  it('rejects with WebGPUUnsupportedError when navigator.gpu is absent', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {},
      configurable: true,
      writable: true,
    });

    const fakeCanvas = {
      transferControlToOffscreen: () => ({}),
      getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
    } as unknown as HTMLCanvasElement;

    await expect(InfiniteCanvas.create({ canvas: fakeCanvas })).rejects.toThrow(
      WebGPUUnsupportedError
    );
  });

  it('rejects with WebGPUUnsupportedError when requestAdapter returns null', async () => {
    Object.defineProperty(globalThis, 'navigator', {
      value: {
        gpu: {
          requestAdapter: vi.fn().mockResolvedValue(null),
        },
      },
      configurable: true,
      writable: true,
    });

    const fakeCanvas = {
      transferControlToOffscreen: () => ({}),
      getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
    } as unknown as HTMLCanvasElement;

    await expect(InfiniteCanvas.create({ canvas: fakeCanvas })).rejects.toThrow(
      WebGPUUnsupportedError
    );
  });

  it('assigns sequential IDs, transfers ArrayBuffers without SharedArrayBuffer, handles events & projectToScreen', async () => {
    const posted: Array<{ message: unknown; transfer: Transferable[] | undefined }> = [];
    let workerInstance: {
      onmessage: ((e: MessageEvent) => void) | null;
      emitMessage: (data: unknown) => void;
      terminate: ReturnType<typeof vi.fn>;
    } | null = null;

    class MockWorker {
      onmessage: ((e: MessageEvent) => void) | null = null;
      private readonly listeners = new Map<string, Set<(e: MessageEvent) => void>>();
      terminate = vi.fn();

      constructor() {
        workerInstance = this;
      }

      addEventListener(type: string, cb: (e: MessageEvent) => void): void {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
      }

      removeEventListener(type: string, cb: (e: MessageEvent) => void): void {
        this.listeners.get(type)?.delete(cb);
      }

      postMessage(message: unknown, transfer?: Transferable[]): void {
        posted.push({ message, transfer });
        if (
          message &&
          typeof message === 'object' &&
          'type' in message &&
          (message as { type: string }).type === 'init'
        ) {
          queueMicrotask(() => {
            this.emitMessage({ type: 'ready', backend: 'webgpu', adapterName: 'MockGPU' });
          });
        }
      }

      emitMessage(data: unknown): void {
        const event = { data } as MessageEvent;
        if (this.onmessage) {
          this.onmessage(event);
        }
        const set = this.listeners.get('message');
        if (set) {
          for (const cb of [...set]) {
            cb(event);
          }
        }
      }
    }

    Object.defineProperty(globalThis, 'navigator', {
      value: {
        gpu: {
          requestAdapter: vi.fn().mockResolvedValue({}),
        },
      },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'Worker', {
      value: MockWorker,
      configurable: true,
      writable: true,
    });

    const fakeOffscreen = { width: 800, height: 600 };
    const fakeCanvas = {
      transferControlToOffscreen: () => fakeOffscreen,
      getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as HTMLCanvasElement;

    const canvas = await InfiniteCanvas.create({
      canvas: fakeCanvas,
      background: '#050508',
      reducedMotion: false,
    });

    const id1 = canvas.addNode({ x: 0, y: 0, z: -100, width: 200, height: 100 });
    const id2 = canvas.addText({
      text: 'Z-CANVAS',
      x: 0,
      y: 20,
      z: -200,
      mode: 'anamorphic-stroke',
    });
    const id3 = canvas.addLine({ x0: 0, y0: 0, z0: 0, x1: 10, y1: 10, z1: -100 });
    expect([id1, id2, id3]).toEqual([1, 2, 3]);

    canvas.setScatterStrength(0.5);
    canvas.flyTo({ x: 0, y: 0, z: -3000 }, { duration: 600 });
    const procId = canvas.addProcedural({
      kind: 'lorenz',
      x: 0,
      y: 0,
      z: -4200,
      scale: 180,
    });
    expect(procId).toBe(4);
    canvas.triggerPulse(-4200);
    canvas.setFxOptions({ vortexEnabled: true, chromaticStrength: 1.0, warpStrength: 0.8 });
    canvas.setTheme('phosphor');
    canvas.setOrbit(0.35, -0.2);
    canvas.setFocusIsolation(-4200, 0.75);
    canvas.setFocusIsolation(null);
    canvas.setPortalRoom(3, 0.9);
    canvas.clearGroup(99);

    const clearGroupCall = posted[posted.length - 1]!;
    expect(clearGroupCall.message).toBeInstanceOf(ArrayBuffer);
    expect(clearGroupCall.transfer).toEqual([clearGroupCall.message]);
    expect(decodeCommandPacket(clearGroupCall.message as ArrayBuffer)).toEqual({
      op: OP_CLEAR_GROUP,
      groupId: 99,
    });

    const portalRoomCall = posted[posted.length - 2]!;
    expect(portalRoomCall.message).toBeInstanceOf(ArrayBuffer);
    expect(portalRoomCall.transfer).toEqual([portalRoomCall.message]);
    const decodedPortalRoomCall = decodeCommandPacket(portalRoomCall.message as ArrayBuffer);
    expect(decodedPortalRoomCall.op).toBe(OP_SET_PORTAL_ROOM);
    if (decodedPortalRoomCall.op === OP_SET_PORTAL_ROOM) {
      expect(decodedPortalRoomCall.roomId).toBe(3);
      expect(decodedPortalRoomCall.roomFade).toBeCloseTo(0.9, 5);
    }

    const clearFocusCall = posted[posted.length - 3]!;
    expect(clearFocusCall.message).toBeInstanceOf(ArrayBuffer);
    expect(clearFocusCall.transfer).toEqual([clearFocusCall.message]);
    const decodedClearFocus = decodeCommandPacket(clearFocusCall.message as ArrayBuffer);
    expect(decodedClearFocus.op).toBe(OP_SET_ORBIT);
    if (decodedClearFocus.op === OP_SET_ORBIT) {
      expect(Number.isNaN(decodedClearFocus.yaw)).toBe(true);
      expect(Number.isNaN(decodedClearFocus.pitch)).toBe(true);
      expect(decodedClearFocus.focusZ).toBe(0);
      expect(decodedClearFocus.isolationStrength).toBe(0);
    }

    const focusCall = posted[posted.length - 4]!;
    const decodedFocus = decodeCommandPacket(focusCall.message as ArrayBuffer);
    expect(decodedFocus.op).toBe(OP_SET_ORBIT);
    if (decodedFocus.op === OP_SET_ORBIT) {
      expect(Number.isNaN(decodedFocus.yaw)).toBe(true);
      expect(Number.isNaN(decodedFocus.pitch)).toBe(true);
      expect(decodedFocus.focusZ).toBe(-4200);
      expect(decodedFocus.isolationStrength).toBeCloseTo(0.75, 5);
    }

    const orbitCall = posted[posted.length - 5]!;
    const decodedOrbit = decodeCommandPacket(orbitCall.message as ArrayBuffer);
    expect(decodedOrbit.op).toBe(OP_SET_ORBIT);
    if (decodedOrbit.op === OP_SET_ORBIT) {
      expect(decodedOrbit.yaw).toBeCloseTo(0.35, 5);
      expect(decodedOrbit.pitch).toBeCloseTo(-0.2, 5);
      expect(Number.isNaN(decodedOrbit.focusZ)).toBe(true);
      expect(decodedOrbit.isolationStrength).toBe(-1);
    }

    const themeCall = posted[posted.length - 6]!;
    expect(themeCall.message).toBeInstanceOf(ArrayBuffer);
    expect(themeCall.transfer).toEqual([themeCall.message]);
    expect(decodeCommandPacket(themeCall.message as ArrayBuffer).op).toBe(OP_SET_THEME);

    const fxCall = posted[posted.length - 7]!;
    expect(fxCall.message).toBeInstanceOf(ArrayBuffer);
    expect(fxCall.transfer).toEqual([fxCall.message]);
    const decodedFxCall = decodeCommandPacket(fxCall.message as ArrayBuffer);
    expect(decodedFxCall.op).toBe(OP_SET_FX);
    if (decodedFxCall.op === OP_SET_FX) {
      expect(decodedFxCall.vortexEnabled).toBe(1);
      expect(decodedFxCall.chromaticStrength).toBe(1.0);
      expect(decodedFxCall.warpStrength).toBeCloseTo(0.8, 5);
    }

    // Verify all binary command packets transferred ArrayBuffers (and never SharedArrayBuffer)
    const nodeMsg = posted[1]!;
    expect(nodeMsg.message).toBeInstanceOf(ArrayBuffer);
    expect(nodeMsg.transfer).toEqual([nodeMsg.message]);
    expect(decodeCommandPacket(nodeMsg.message as ArrayBuffer).op).toBe(OP_ADD_NODE);

    const textMsg = posted[2]!;
    const textPayload = textMsg.message as { type: string; textBuffer: ArrayBuffer };
    expect(textPayload.type).toBe('addText');
    expect(textMsg.transfer).toEqual([textPayload.textBuffer]);
    expect(decodeTextBuffer(textPayload.textBuffer)).toBe('Z-CANVAS');

    const clicks: number[] = [];
    const offClick = canvas.on('node:click', (ev) => clicks.push(ev.nodeId));
    workerInstance!.emitMessage({
      type: 'node:click',
      nodeId: 1,
      x: 0,
      y: 0,
      z: -100,
      screenX: 400,
      screenY: 300,
    });
    expect(clicks).toEqual([1]);
    offClick();

    const projPromise = canvas.projectToScreen(1);
    const projReq = posted[posted.length - 1]!.message as {
      type: string;
      requestId: number;
      nodeId: number;
    };
    expect(projReq.type).toBe('projectToScreen');
    workerInstance!.emitMessage({
      type: 'projectResult',
      requestId: projReq.requestId,
      nodeId: 1,
      x: 400,
      y: 300,
      scale: 1.2,
      visible: true,
    });
    await expect(projPromise).resolves.toEqual({
      x: 400,
      y: 300,
      scale: 1.2,
      visible: true,
    });

    canvas.destroy();
    const destroyMsg = posted[posted.length - 1]!;
    expect(decodeCommandPacket(destroyMsg.message as ArrayBuffer).op).toBe(OP_DESTROY);
  });

  it('rejects in-flight projectToScreen promises when InfiniteCanvas.destroy() is called', async () => {
    interface MockWorkerHandle {
      onmessage: ((e: MessageEvent) => void) | null;
      onerror: ((e: ErrorEvent) => void) | null;
      emitMessage: (data: unknown) => void;
      terminate: ReturnType<typeof vi.fn>;
    }
    let workerInstance: MockWorkerHandle | null = null;

    class MockWorker implements MockWorkerHandle {
      onmessage: ((e: MessageEvent) => void) | null = null;
      onerror: ((e: ErrorEvent) => void) | null = null;
      private readonly listeners = new Map<string, Set<(e: MessageEvent) => void>>();
      terminate = vi.fn();

      constructor() {
        workerInstance = this;
      }

      addEventListener(type: string, cb: (e: MessageEvent) => void): void {
        if (!this.listeners.has(type)) this.listeners.set(type, new Set());
        this.listeners.get(type)!.add(cb);
      }

      removeEventListener(type: string, cb: (e: MessageEvent) => void): void {
        this.listeners.get(type)?.delete(cb);
      }

      postMessage(message: unknown): void {
        if (
          message &&
          typeof message === 'object' &&
          'type' in message &&
          (message as { type: string }).type === 'init'
        ) {
          queueMicrotask(() => {
            this.emitMessage({ type: 'ready', backend: 'webgpu' });
          });
        }
      }

      emitMessage(data: unknown): void {
        const event = { data } as MessageEvent;
        if (this.onmessage) {
          this.onmessage(event);
        }
        const set = this.listeners.get('message');
        if (set) {
          for (const cb of [...set]) {
            cb(event);
          }
        }
      }
    }

    Object.defineProperty(globalThis, 'navigator', {
      value: { gpu: { requestAdapter: vi.fn().mockResolvedValue({}) } },
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'Worker', {
      value: MockWorker,
      configurable: true,
      writable: true,
    });

    const fakeCanvas = {
      transferControlToOffscreen: () => ({ width: 800, height: 600 }),
      getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as HTMLCanvasElement;

    const canvas = await InfiniteCanvas.create({
      canvas: fakeCanvas,
      reducedMotion: false,
    });
    expect(workerInstance).not.toBeNull();

    const p1 = canvas.projectToScreen(1);
    const p2 = canvas.projectToScreen(2);
    canvas.destroy();

    await expect(p1).rejects.toThrow('InfiniteCanvas destroyed before projection completed.');
    await expect(p2).rejects.toThrow('InfiniteCanvas destroyed before projection completed.');
    await expect(canvas.projectToScreen(3)).rejects.toThrow('InfiniteCanvas has been destroyed.');
  });

  it('handles runtime worker.onerror by rejecting pendingProjections and destroying the instance', async () => {
    vi.useFakeTimers();
    try {
      const posted: unknown[] = [];
      interface MockWorkerHandle {
        onmessage: ((e: MessageEvent) => void) | null;
        onerror: ((e: ErrorEvent) => void) | null;
        emitMessage: (data: unknown) => void;
        terminate: ReturnType<typeof vi.fn>;
      }
      const workers: MockWorkerHandle[] = [];

      class MockWorker implements MockWorkerHandle {
        onmessage: ((e: MessageEvent) => void) | null = null;
        onerror: ((e: ErrorEvent) => void) | null = null;
        private readonly listeners = new Map<string, Set<(e: MessageEvent) => void>>();
        terminate = vi.fn();

        constructor() {
          workers.push(this);
        }

        addEventListener(type: string, cb: (e: MessageEvent) => void): void {
          if (!this.listeners.has(type)) this.listeners.set(type, new Set());
          this.listeners.get(type)!.add(cb);
        }

        removeEventListener(type: string, cb: (e: MessageEvent) => void): void {
          this.listeners.get(type)?.delete(cb);
        }

        postMessage(message: unknown): void {
          posted.push(message);
          if (
            message &&
            typeof message === 'object' &&
            'type' in message &&
            (message as { type: string }).type === 'init'
          ) {
            queueMicrotask(() => {
              this.emitMessage({ type: 'ready', backend: 'webgpu' });
            });
          }
        }

        emitMessage(data: unknown): void {
          const event = { data } as MessageEvent;
          if (this.onmessage) {
            this.onmessage(event);
          }
          const set = this.listeners.get('message');
          if (set) {
            for (const cb of [...set]) {
              cb(event);
            }
          }
        }
      }

      Object.defineProperty(globalThis, 'navigator', {
        value: { gpu: { requestAdapter: vi.fn().mockResolvedValue({}) } },
        configurable: true,
        writable: true,
      });
      Object.defineProperty(globalThis, 'Worker', {
        value: MockWorker,
        configurable: true,
        writable: true,
      });

      const fakeCanvas = {
        transferControlToOffscreen: () => ({ width: 800, height: 600 }),
        getBoundingClientRect: () => ({ width: 800, height: 600, left: 0, top: 0 }),
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      } as unknown as HTMLCanvasElement;

      const canvas = await InfiniteCanvas.create({
        canvas: fakeCanvas,
        reducedMotion: false,
      });

      const workerInstance = workers[0]!;
      expect(typeof workerInstance.onerror).toBe('function');

      const pending1 = canvas.projectToScreen(10);
      const pending2 = canvas.projectToScreen(11);

      workerInstance.onerror!({ message: 'Unexpected WASM runtime trap' } as ErrorEvent);

      await expect(pending1).rejects.toThrow('Unexpected WASM runtime trap');
      await expect(pending2).rejects.toThrow('Unexpected WASM runtime trap');
      expect(() => canvas.addNode({ x: 0, y: 0, z: 0, width: 10, height: 10 })).toThrow(
        'InfiniteCanvas has been destroyed.'
      );

      const lastMsg = posted[posted.length - 1] as ArrayBuffer;
      expect(decodeCommandPacket(lastMsg).op).toBe(OP_DESTROY);

      vi.advanceTimersByTime(60);
      expect(workerInstance.terminate).toHaveBeenCalledTimes(1);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('input.ts keyboard navigation and wheel deltaMode normalization', () => {
  const originalWindow = globalThis.window;
  const originalHTMLElement = globalThis.HTMLElement;
  const originalResizeObserver = globalThis.ResizeObserver;

  afterEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'HTMLElement', {
      value: originalHTMLElement,
      configurable: true,
      writable: true,
    });
    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: originalResizeObserver,
      configurable: true,
      writable: true,
    });
  });

  function setupInputHarness(innerHeight = 900) {
    const canvasListeners = new Map<string, (event: unknown) => void>();
    const windowListeners = new Map<string, (event: unknown) => void>();
    const packets: ArrayBuffer[] = [];

    const fakeWindow = {
      innerHeight,
      devicePixelRatio: 1,
      addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        windowListeners.set(type, cb);
      }),
      removeEventListener: vi.fn((type: string) => {
        windowListeners.delete(type);
      }),
    };

    Object.defineProperty(globalThis, 'window', {
      value: fakeWindow,
      configurable: true,
      writable: true,
    });

    const fakeCanvas = {
      getBoundingClientRect: () => ({ width: 800, height: 600, left: 40, top: 20 }),
      addEventListener: vi.fn((type: string, cb: (event: unknown) => void) => {
        canvasListeners.set(type, cb);
      }),
      removeEventListener: vi.fn((type: string) => {
        canvasListeners.delete(type);
      }),
    } as unknown as HTMLCanvasElement;

    const dispose = attachInputListeners({
      canvas: fakeCanvas,
      dispatchPacket: (buf) => packets.push(buf),
      reducedMotionOverride: false,
    });

    return { canvasListeners, windowListeners, packets, dispose };
  }

  it('dispatches OP_KEY_STEP and calls preventDefault() for navigation keys outside editable/sr-only targets', () => {
    const { windowListeners, packets, dispose } = setupInputHarness();
    const onKeyDown = windowListeners.get('keydown')!;
    expect(onKeyDown).toBeTypeOf('function');

    const cases = [
      { key: 'ArrowUp', shiftKey: false, dx: 0, dy: 0, dz: -1, modifiers: 0 },
      { key: 'PageUp', shiftKey: true, dx: 0, dy: 0, dz: -1, modifiers: KEY_MOD_SHIFT },
      { key: 'ArrowDown', shiftKey: false, dx: 0, dy: 0, dz: 1, modifiers: 0 },
      { key: 'PageDown', shiftKey: false, dx: 0, dy: 0, dz: 1, modifiers: 0 },
      { key: 'ArrowLeft', shiftKey: false, dx: -1, dy: 0, dz: 0, modifiers: 0 },
      { key: 'ArrowRight', shiftKey: true, dx: 1, dy: 0, dz: 0, modifiers: KEY_MOD_SHIFT },
    ];

    for (const c of cases) {
      const preventDefault = vi.fn();
      onKeyDown({
        key: c.key,
        shiftKey: c.shiftKey,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        target: null,
        preventDefault,
      });
      expect(preventDefault).toHaveBeenCalledTimes(1);
      const decoded = decodeCommandPacket(packets[packets.length - 1]!);
      expect(decoded).toEqual({
        op: OP_KEY_STEP,
        dx: c.dx,
        dy: c.dy,
        dz: c.dz,
        modifiers: c.modifiers,
      });
    }

    // Unhandled keys do not dispatch or call preventDefault
    const prevCount = packets.length;
    const unhandledPrevent = vi.fn();
    onKeyDown({
      key: 'a',
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      target: null,
      preventDefault: unhandledPrevent,
    });
    expect(unhandledPrevent).not.toHaveBeenCalled();
    expect(packets.length).toBe(prevCount);

    dispose();
  });

  it('bypasses OP_KEY_STEP and preventDefault for editable elements, and bypasses preventDefault for modifier shortcuts and .sr-only-focusable', () => {
    class MockHTMLElement {
      tagName: string;
      isContentEditable: boolean;
      private readonly srOnlyMatch: boolean;

      constructor(tagName: string, isContentEditable = false, srOnlyMatch = false) {
        this.tagName = tagName;
        this.isContentEditable = isContentEditable;
        this.srOnlyMatch = srOnlyMatch;
      }

      closest(selector: string): MockHTMLElement | null {
        if (selector === '.sr-only-focusable' && this.srOnlyMatch) {
          return this;
        }
        return null;
      }
    }

    Object.defineProperty(globalThis, 'HTMLElement', {
      value: MockHTMLElement,
      configurable: true,
      writable: true,
    });

    const { windowListeners, packets, dispose } = setupInputHarness();
    const onKeyDown = windowListeners.get('keydown')!;

    // 1. Editable targets bypass both OP_KEY_STEP and preventDefault
    for (const target of [
      new MockHTMLElement('INPUT'),
      new MockHTMLElement('TEXTAREA'),
      new MockHTMLElement('SELECT'),
      new MockHTMLElement('DIV', true),
    ]) {
      const preventDefault = vi.fn();
      onKeyDown({
        key: 'ArrowDown',
        shiftKey: false,
        ctrlKey: false,
        altKey: false,
        metaKey: false,
        target,
        preventDefault,
      });
      expect(preventDefault).not.toHaveBeenCalled();
      expect(packets).toHaveLength(0);
    }

    // 2. Modifier keys (Alt+ArrowLeft, Ctrl+ArrowUp, Meta+ArrowRight) bypass preventDefault
    const modCases = [
      { key: 'ArrowLeft', ctrlKey: false, altKey: true, metaKey: false, mod: KEY_MOD_ALT },
      { key: 'ArrowUp', ctrlKey: true, altKey: false, metaKey: false, mod: KEY_MOD_CTRL },
      { key: 'ArrowRight', ctrlKey: false, altKey: false, metaKey: true, mod: KEY_MOD_META },
    ];
    for (const mc of modCases) {
      const preventDefault = vi.fn();
      onKeyDown({
        key: mc.key,
        shiftKey: false,
        ctrlKey: mc.ctrlKey,
        altKey: mc.altKey,
        metaKey: mc.metaKey,
        target: new MockHTMLElement('CANVAS'),
        preventDefault,
      });
      expect(preventDefault).not.toHaveBeenCalled();
      const decoded = decodeCommandPacket(packets[packets.length - 1]!);
      expect(decoded.op).toBe(OP_KEY_STEP);
      if (decoded.op === OP_KEY_STEP) {
        expect(decoded.modifiers).toBe(mc.mod);
      }
    }

    // 3. Elements inside .sr-only-focusable bypass preventDefault
    const srPrevent = vi.fn();
    onKeyDown({
      key: 'ArrowDown',
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      target: new MockHTMLElement('BUTTON', false, true),
      preventDefault: srPrevent,
    });
    expect(srPrevent).not.toHaveBeenCalled();
    expect(decodeCommandPacket(packets[packets.length - 1]!).op).toBe(OP_KEY_STEP);

    // 4. Regular non-editable element outside .sr-only-focusable calls preventDefault
    const canvasPrevent = vi.fn();
    onKeyDown({
      key: 'ArrowDown',
      shiftKey: false,
      ctrlKey: false,
      altKey: false,
      metaKey: false,
      target: new MockHTMLElement('DIV', false, false),
      preventDefault: canvasPrevent,
    });
    expect(canvasPrevent).toHaveBeenCalledTimes(1);

    dispose();
  });

  it('normalizes wheel deltaMode for DOM_DELTA_PIXEL (0), DOM_DELTA_LINE (1), and DOM_DELTA_PAGE (2)', () => {
    const { canvasListeners, packets, dispose } = setupInputHarness(900);
    const onWheel = canvasListeners.get('wheel')!;
    expect(onWheel).toBeTypeOf('function');

    // DOM_DELTA_PIXEL (0)
    const p0 = vi.fn();
    onWheel({
      deltaMode: 0,
      deltaX: 12,
      deltaY: 45,
      deltaZ: 0,
      ctrlKey: false,
      metaKey: false,
      clientX: 140,
      clientY: 120,
      preventDefault: p0,
    });
    expect(p0).toHaveBeenCalledTimes(1);
    expect(decodeCommandPacket(packets[0]!)).toEqual({
      op: OP_WHEEL,
      deltaX: 12,
      deltaY: 45,
      deltaZ: 0,
      ctrlOrMeta: 0,
      clientX: 100,
      clientY: 100,
    });

    // DOM_DELTA_LINE (1) -> * 16
    const p1 = vi.fn();
    onWheel({
      deltaMode: 1,
      deltaX: -2,
      deltaY: 3,
      deltaZ: 1,
      ctrlKey: true,
      metaKey: false,
      clientX: 240,
      clientY: 220,
      preventDefault: p1,
    });
    expect(p1).toHaveBeenCalledTimes(1);
    expect(decodeCommandPacket(packets[1]!)).toEqual({
      op: OP_WHEEL,
      deltaX: -32,
      deltaY: 48,
      deltaZ: 16,
      ctrlOrMeta: 1,
      clientX: 200,
      clientY: 200,
    });

    // DOM_DELTA_PAGE (2) -> * window.innerHeight (900)
    const p2 = vi.fn();
    onWheel({
      deltaMode: 2,
      deltaX: 0,
      deltaY: 1,
      deltaZ: -0.5,
      ctrlKey: false,
      metaKey: true,
      clientX: 40,
      clientY: 20,
      preventDefault: p2,
    });
    expect(p2).toHaveBeenCalledTimes(1);
    expect(decodeCommandPacket(packets[2]!)).toEqual({
      op: OP_WHEEL,
      deltaX: 0,
      deltaY: 900,
      deltaZ: -450,
      ctrlOrMeta: 1,
      clientX: 0,
      clientY: 0,
    });

    dispose();
  });

  it('prefers devicePixelContentBoxSize when provided by ResizeObserver and falls back when absent', () => {
    const observeCalls: Array<{ target: unknown; options?: ResizeObserverOptions }> = [];
    let observerCallback: ((entries: unknown[]) => void) | null = null;
    let throwOnBoxOption = false;

    class MockResizeObserver {
      constructor(cb: (entries: unknown[]) => void) {
        observerCallback = cb;
      }
      observe(target: unknown, options?: ResizeObserverOptions): void {
        if (throwOnBoxOption && options?.box === 'device-pixel-content-box') {
          throw new TypeError('device-pixel-content-box unsupported');
        }
        observeCalls.push({ target, options });
      }
      disconnect = vi.fn();
    }

    Object.defineProperty(globalThis, 'ResizeObserver', {
      value: MockResizeObserver,
      configurable: true,
      writable: true,
    });

    const packets: ArrayBuffer[] = [];
    Object.defineProperty(globalThis, 'window', {
      value: {
        innerHeight: 900,
        devicePixelRatio: 1.25,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      },
      configurable: true,
      writable: true,
    });

    const fakeCanvas = {
      getBoundingClientRect: () => ({ width: 1280, height: 800, left: 0, top: 0 }),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    } as unknown as HTMLCanvasElement;

    const dispose1 = attachInputBridge({
      canvas: fakeCanvas,
      dispatchPacket: (buf) => packets.push(buf),
      reducedMotionOverride: false,
    });

    expect(observeCalls[0]).toEqual({
      target: fakeCanvas,
      options: { box: 'device-pixel-content-box' },
    });

    // 1. Entry with devicePixelContentBoxSize uses exact physical dimensions (1601x1001 @ dpr 1.25)
    observerCallback!([
      {
        target: fakeCanvas,
        devicePixelContentBoxSize: [{ inlineSize: 1601, blockSize: 1001 }],
        contentRect: { width: 1280.4, height: 800.4 },
      },
    ]);

    expect(packets).toHaveLength(1);
    const decodedExact = decodeCommandPacket(packets[0]!);
    expect(decodedExact.op).toBe(OP_RESIZE);
    if (decodedExact.op === OP_RESIZE) {
      expect(decodedExact.dpr).toBe(1.25);
      expect(Math.round(decodedExact.width * decodedExact.dpr)).toBe(1601);
      expect(Math.round(decodedExact.height * decodedExact.dpr)).toBe(1001);
    }

    dispose1();

    // 2. Fallback when observe({ box: 'device-pixel-content-box' }) throws & devicePixelContentBoxSize is absent
    throwOnBoxOption = true;
    observeCalls.length = 0;
    packets.length = 0;

    const dispose2 = attachInputBridge({
      canvas: fakeCanvas,
      dispatchPacket: (buf) => packets.push(buf),
      reducedMotionOverride: false,
    });

    expect(observeCalls[0]).toEqual({ target: fakeCanvas, options: undefined });
    observerCallback!([
      {
        target: fakeCanvas,
        contentRect: { width: 1280.4, height: 800.4 },
      },
    ]);

    expect(packets).toHaveLength(1);
    expect(decodeCommandPacket(packets[0]!)).toEqual({
      op: OP_RESIZE,
      width: 1280,
      height: 800,
      dpr: 1.25,
    });

    dispose2();
  });
});
