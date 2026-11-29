import { computePackOrder } from './order';
import { PackSource, ResourcePackInput } from './types';

function makePack(
  id: string,
  dropIndex: number,
  opts: {
    name?: string;
    slug?: string | null;
    source?: PackSource;
    projectId?: string | null;
    descriptionText?: string;
    requiredProjectIds?: string[];
    files?: string[];
  } = {}
): ResourcePackInput {
  const name = opts.name ?? id;
  return {
    id,
    fileName: `${id}.zip`,
    displayName: name,
    dropIndex,
    files: opts.files ?? [`assets/minecraft/textures/${id}.png`],
    mcmeta: {
      packFormat: 34,
      supportedFormats: null,
      description: null,
      overlays: []
    },
    meta: {
      source: opts.source ?? 'modrinth',
      projectId: opts.projectId ?? `mr:${id}`,
      name,
      slug: opts.slug ?? id.toLowerCase().replace(/\s+/g, '-'),
      descriptionText: opts.descriptionText ?? '',
      requiredProjectIds: opts.requiredProjectIds ?? [],
      iconUrl: null
    }
  };
}

describe('computePackOrder', () => {
  it('orders declared required dependency above its base pack (strong-dep)', () => {
    const base = makePack('base', 0, {
      name: 'Fresh Animations',
      projectId: 'mr:fa'
    });
    const addon = makePack('addon', 1, {
      name: 'Piglin Pack',
      projectId: 'mr:pig',
      requiredProjectIds: ['mr:fa']
    });
    const res = computePackOrder([base, addon]);
    expect(res.ordered.map((p) => p.id)).toEqual(['addon', 'base']);
    expect(res.ordered[0].reason).toContain('required dependency');
    expect(res.ordered[0].checkThis).toBeFalse();
  });

  it('orders by description text: above, below, requires, made for (strong-text)', () => {
    const fa = makePack('fa', 0, {
      name: 'Fresh Animations',
      slug: 'fresh-animations'
    });
    const ext = makePack('ext', 1, {
      name: 'Extensions',
      descriptionText:
        'Load these packs above Fresh Animations for best results.'
    });
    const pig = makePack('pig', 2, {
      name: 'Piglins',
      descriptionText: 'Made for fresh-animations.'
    });
    const under = makePack('under', 3, {
      name: 'Base Override',
      descriptionText: 'Place this pack below Fresh Animations.'
    });
    const res = computePackOrder([fa, ext, pig, under]);
    const ids = res.ordered.map((p) => p.id);
    expect(ids.indexOf('ext')).toBeLessThan(ids.indexOf('fa'));
    expect(ids.indexOf('pig')).toBeLessThan(ids.indexOf('fa'));
    expect(ids.indexOf('fa')).toBeLessThan(ids.indexOf('under'));
  });

  it('orders by pack name containment (medium-name)', () => {
    const base = makePack('fa', 0, { name: 'Fresh Animations' });
    const details = makePack('fad', 1, { name: 'Fresh Animations Details' });
    const res = computePackOrder([base, details]);
    expect(res.ordered.map((p) => p.id)).toEqual(['fad', 'fa']);
    expect(res.ordered[0].reason).toContain('name contains');
  });

  it('orders clashing packs by weak overlap: smaller tweak and local packs go above', () => {
    const big = makePack('big', 0, {
      name: 'Big Pack',
      files: [
        'assets/m/a.png',
        'assets/m/b.png',
        'assets/m/c.png',
        'assets/m/d.png'
      ]
    });
    const tweak = makePack('tweak', 1, {
      name: 'Small Tweak',
      files: ['assets/m/a.png']
    });
    const local = makePack('local', 2, {
      name: 'My Local Pack',
      source: 'local',
      projectId: null,
      files: [
        'assets/m/a.png',
        'assets/m/x.png',
        'assets/m/y.png',
        'assets/m/z.png',
        'assets/m/w.png'
      ]
    });
    const res = computePackOrder([big, tweak, local]);
    const ids = res.ordered.map((p) => p.id);
    expect(ids).toEqual(['local', 'tweak', 'big']);
    expect(res.ordered[0].clashes.length).toBe(2);
    expect(res.ordered[0].checkThis).toBeFalse();
  });

  it('lets stronger rules override weaker rules', () => {
    const smallBase = makePack('small', 0, {
      name: 'Small Base',
      projectId: 'mr:small',
      files: ['assets/m/shared.png']
    });
    const bigAddon = makePack('big', 1, {
      name: 'Big Addon',
      projectId: 'mr:big',
      requiredProjectIds: ['mr:small'],
      files: [
        'assets/m/shared.png',
        'assets/m/1.png',
        'assets/m/2.png',
        'assets/m/3.png'
      ]
    });
    const res = computePackOrder([smallBase, bigAddon]);
    expect(res.ordered.map((p) => p.id)).toEqual(['big', 'small']);
  });

  it('drops weak edges that would create a cycle without flagging checkThis', () => {
    const a = makePack('a', 0, {
      name: 'Alpha',
      projectId: 'mr:a',
      requiredProjectIds: ['mr:b'],
      files: ['assets/m/1.png', 'assets/m/2.png', 'assets/m/3.png']
    });
    const b = makePack('b', 1, {
      name: 'Beta',
      projectId: 'mr:b',
      requiredProjectIds: ['mr:c'],
      files: ['assets/m/x.png']
    });
    const c = makePack('c', 2, {
      name: 'Gamma',
      projectId: 'mr:c',
      files: ['assets/m/1.png']
    });
    const res = computePackOrder([a, b, c]);
    expect(res.ordered.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(res.ordered.some((p) => p.checkThis)).toBeFalse();
  });

  it('flags both packs "check this" on a cycle between strong edges', () => {
    const a = makePack('a', 0, {
      name: 'Pack A',
      projectId: 'mr:a',
      requiredProjectIds: ['mr:b'],
      files: ['assets/m/shared.png']
    });
    const b = makePack('b', 1, {
      name: 'Pack B',
      projectId: 'mr:b',
      requiredProjectIds: ['mr:a'],
      files: ['assets/m/shared.png']
    });
    const res = computePackOrder([a, b]);
    expect(res.ordered.every((p) => p.checkThis)).toBeTrue();
    expect(res.ordered[0].reason).toContain('check this');
  });

  it('flags undecided equal-size non-local clashes as "check this"', () => {
    const a = makePack('a', 0, {
      name: 'Pack A',
      files: ['assets/m/shared.png']
    });
    const b = makePack('b', 1, {
      name: 'Pack B',
      files: ['assets/m/shared.png']
    });
    const res = computePackOrder([a, b]);
    expect(res.ordered.every((p) => p.checkThis)).toBeTrue();
    expect(res.ordered[0].clashes[0].undecided).toBeTrue();
  });

  it('preserves drop order for ties and marks non-clashing packs "order doesn\'t matter"', () => {
    const a = makePack('a', 0, { name: 'Alpha' });
    const b = makePack('b', 1, { name: 'Beta' });
    const c = makePack('c', 2, { name: 'Gamma' });
    const res = computePackOrder([c, a, b]);
    expect(res.ordered.map((p) => p.id)).toEqual(['a', 'b', 'c']);
    expect(
      res.ordered.every((p) => p.reason === "order doesn't matter")
    ).toBeTrue();
    expect(res.ordered.every((p) => !p.orderMatters)).toBeTrue();
  });

  it('preserves manual drag order and labels manual rows "set by you"', () => {
    const a = makePack('a', 0, { name: 'Alpha', projectId: 'mr:a' });
    const b = makePack('b', 1, { name: 'Beta', requiredProjectIds: ['mr:a'] });
    const res = computePackOrder([a, b], ['a', 'b']);
    expect(res.ordered.map((p) => p.id)).toEqual(['a', 'b']);
    expect(
      res.ordered.every((p) => p.manual && p.reason === 'set by you')
    ).toBeTrue();
  });

  it('detects clashes using resolved overlay paths and ignores non-matching overlays', () => {
    const base = makePack('base', 0, {
      name: 'Base Pack',
      files: [
        'assets/minecraft/textures/root.png',
        '20-3/assets/minecraft/optifine/cem/allay.jem',
        '21-5/assets/minecraft/optifine/cem/future.jem'
      ]
    });
    base.mcmeta = {
      packFormat: 15,
      supportedFormats: { min: 15, max: 75 },
      description: null,
      overlays: [
        {
          directory: '20-3',
          formats: { min_inclusive: 22, max_inclusive: 75 }
        },
        { directory: '21-5', formats: { min_inclusive: 55, max_inclusive: 75 } }
      ]
    };
    const tweak = makePack('tweak', 1, {
      name: 'Local Tweak',
      source: 'local',
      projectId: null,
      files: [
        'assets/minecraft/optifine/cem/allay.jem',
        'assets/minecraft/optifine/cem/future.jem'
      ]
    });
    const res = computePackOrder([base, tweak], undefined, 34);
    expect(res.ordered.map((p) => p.id)).toEqual(['tweak', 'base']);
    expect(res.ordered[0].clashes.length).toBe(1);
    expect(res.ordered[0].clashes[0].paths).toEqual([
      'assets/minecraft/optifine/cem/allay.jem'
    ]);
  });
});
