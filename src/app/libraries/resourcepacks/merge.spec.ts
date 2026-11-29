import { mergeResourcePacks } from './merge';
import { parsePackMcmeta } from './pack-format';
import { MergePackData } from './types';

const enc = new TextEncoder();
const dec = new TextDecoder();

function pack(
  id: string,
  name: string,
  entries: Record<string, string | Uint8Array>,
  opts: { mcmetaJson?: string; packPng?: Uint8Array | null } = {}
): MergePackData {
  const files = new Map<string, Uint8Array>();
  for (const [k, v] of Object.entries(entries)) {
    files.set(k, typeof v === 'string' ? enc.encode(v) : v);
  }
  const mcmeta = opts.mcmetaJson
    ? parsePackMcmeta(opts.mcmetaJson)
    : {
        packFormat: 34,
        supportedFormats: null,
        description: null,
        overlays: []
      };
  return { id, name, mcmeta, files, packPng: opts.packPng ?? null };
}

function readJson(files: Map<string, Uint8Array>, path: string): any {
  const raw = files.get(path);
  expect(raw).withContext(`missing ${path}`).toBeDefined();
  return JSON.parse(dec.decode(raw!));
}

describe('mergeResourcePacks', () => {
  it('merges lang json keys with higher pack winning per key', () => {
    const top = pack('top', 'Top', {
      'assets/minecraft/lang/en_us.json': JSON.stringify({
        a: 'top-a',
        b: 'top-b'
      })
    });
    const bot = pack('bot', 'Bot', {
      'assets/minecraft/lang/en_us.json': JSON.stringify({
        a: 'bot-a',
        c: 'bot-c'
      })
    });
    const out = mergeResourcePacks([top, bot]);
    expect(readJson(out.files, 'assets/minecraft/lang/en_us.json')).toEqual({
      a: 'top-a',
      b: 'top-b',
      c: 'bot-c'
    });
  });

  it('merges sounds.json: replace:true replaces, replace:false/omitted appends sounds', () => {
    const top = pack('top', 'Top', {
      'assets/minecraft/sounds.json': JSON.stringify({
        'mob.pig.say': { sounds: ['custom/pig_top'], subtitle: 'top.sub' },
        'mob.cow.say': { replace: true, sounds: ['custom/cow_only'] }
      })
    });
    const bot = pack('bot', 'Bot', {
      'assets/minecraft/sounds.json': JSON.stringify({
        'mob.pig.say': { replace: true, sounds: ['custom/pig_bot'] },
        'mob.cow.say': { sounds: ['custom/cow_bot'] },
        'mob.sheep.say': { sounds: ['custom/sheep_bot'] }
      })
    });
    const out = mergeResourcePacks([top, bot]);
    const sounds = readJson(out.files, 'assets/minecraft/sounds.json');
    expect(sounds['mob.pig.say']).toEqual({
      replace: true,
      sounds: ['custom/pig_bot', 'custom/pig_top'],
      subtitle: 'top.sub'
    });
    expect(sounds['mob.cow.say']).toEqual({
      replace: true,
      sounds: ['custom/cow_only']
    });
    expect(sounds['mob.sheep.say']).toEqual({ sounds: ['custom/sheep_bot'] });
  });

  it('combines atlases sources bottom -> top', () => {
    const top = pack('top', 'Top', {
      'assets/minecraft/atlases/blocks.json': JSON.stringify({
        sources: [{ type: 'single', resource: 'top/tex' }]
      })
    });
    const bot = pack('bot', 'Bot', {
      'assets/minecraft/atlases/blocks.json': JSON.stringify({
        sources: [{ type: 'directory', source: 'bot', prefix: 'bot/' }]
      })
    });
    const out = mergeResourcePacks([top, bot]);
    expect(readJson(out.files, 'assets/minecraft/atlases/blocks.json')).toEqual(
      {
        sources: [
          { type: 'directory', source: 'bot', prefix: 'bot/' },
          { type: 'single', resource: 'top/tex' }
        ]
      }
    );
  });

  it('combines font providers top -> bottom (higher priority first)', () => {
    const top = pack('top', 'Top', {
      'assets/minecraft/font/default.json': JSON.stringify({
        providers: [{ type: 'bitmap', file: 'top.png' }]
      })
    });
    const bot = pack('bot', 'Bot', {
      'assets/minecraft/font/default.json': JSON.stringify({
        providers: [{ type: 'bitmap', file: 'bot.png' }]
      })
    });
    const out = mergeResourcePacks([top, bot]);
    expect(readJson(out.files, 'assets/minecraft/font/default.json')).toEqual({
      providers: [
        { type: 'bitmap', file: 'top.png' },
        { type: 'bitmap', file: 'bot.png' }
      ]
    });
  });

  it('builds one overlay-free pack.mcmeta with target format and supported_formats = [target, target]', () => {
    const top = pack(
      'top',
      'Pack Top',
      { 'assets/minecraft/textures/a.png': 'top-a' },
      {
        mcmetaJson: JSON.stringify({
          pack: {
            pack_format: 34,
            supported_formats: [15, 46],
            description: 't'
          }
        }),
        packPng: new Uint8Array([1, 2, 3])
      }
    );
    const bot = pack(
      'bot',
      'Pack Bot',
      { 'assets/minecraft/textures/b.png': 'bot-b' },
      {
        mcmetaJson: JSON.stringify({
          pack: { pack_format: 15, description: 'b' }
        }),
        packPng: new Uint8Array([9, 9, 9])
      }
    );
    const out = mergeResourcePacks([top, bot], '1.21.4');
    const mcmeta = readJson(out.files, 'pack.mcmeta');
    expect(out.packFormat).toBe(46);
    expect(mcmeta.pack.pack_format).toBe(46);
    expect(mcmeta.pack.supported_formats).toEqual({
      min_inclusive: 46,
      max_inclusive: 46
    });
    expect(mcmeta.pack.description).toBe('Merged: Pack Top, Pack Bot');
    expect(mcmeta.overlays).toBeUndefined();
    expect(out.files.get('pack.png')).toEqual(new Uint8Array([1, 2, 3]));
  });

  it('applies matching overlays in entries order onto pack root and drops non-matching overlays', () => {
    const p = pack(
      'fa',
      'Fresh Animations',
      {
        'assets/minecraft/optifine/cem/allay.jem': 'root-allay',
        'assets/minecraft/optifine/cem/pig.jem': 'root-pig',
        '20-3/assets/minecraft/optifine/cem/allay.jem': 'ov-20-3-allay',
        '20-3/assets/minecraft/optifine/cem/bat.jem': 'ov-20-3-bat',
        '21-1/assets/minecraft/optifine/cem/allay.jem': 'ov-21-1-allay',
        '21-5/assets/minecraft/optifine/cem/allay.jem': 'ov-21-5-allay',
        '21-5/assets/minecraft/optifine/cem/future.jem': 'ov-21-5-future'
      },
      {
        mcmetaJson: JSON.stringify({
          pack: { pack_format: 15, description: 'FA' },
          overlays: {
            entries: [
              {
                directory: '20-3',
                formats: { min_inclusive: 22, max_inclusive: 75 }
              },
              { directory: '21-1', formats: [34, 75] },
              {
                directory: '21-5',
                formats: { min_inclusive: 55, max_inclusive: 75 }
              }
            ]
          }
        })
      }
    );
    const out = mergeResourcePacks([p], '1.21.1');
    expect(
      dec.decode(out.files.get('assets/minecraft/optifine/cem/allay.jem')!)
    ).toBe('ov-21-1-allay');
    expect(
      dec.decode(out.files.get('assets/minecraft/optifine/cem/bat.jem')!)
    ).toBe('ov-20-3-bat');
    expect(
      dec.decode(out.files.get('assets/minecraft/optifine/cem/pig.jem')!)
    ).toBe('root-pig');
    expect(
      out.files.has('assets/minecraft/optifine/cem/future.jem')
    ).toBeFalse();
    expect(
      [...out.files.keys()].some((k) => /^(20-3|21-1|21-5)\//.test(k))
    ).toBeFalse();
    const mcmeta = readJson(out.files, 'pack.mcmeta');
    expect(mcmeta.overlays).toBeUndefined();
    expect(mcmeta.pack.pack_format).toBe(34);
    expect(mcmeta.pack.supported_formats).toEqual({
      min_inclusive: 34,
      max_inclusive: 34
    });
  });

  it('prevents a low pack matching overlay from beating a high pack root file', () => {
    const high = pack('high', 'Local Tweak', {
      'assets/minecraft/optifine/cem/allay.jem': 'high-root-allay'
    });
    const low = pack(
      'low',
      'Fresh Animations',
      {
        'assets/minecraft/optifine/cem/allay.jem': 'low-root-allay',
        '20-3/assets/minecraft/optifine/cem/allay.jem': 'low-overlay-allay'
      },
      {
        mcmetaJson: JSON.stringify({
          pack: { pack_format: 15, description: 'FA' },
          overlays: {
            entries: [
              {
                directory: '20-3',
                formats: { min_inclusive: 22, max_inclusive: 75 }
              }
            ]
          }
        })
      }
    );
    const out = mergeResourcePacks([high, low], '1.21.1');
    expect(
      dec.decode(out.files.get('assets/minecraft/optifine/cem/allay.jem')!)
    ).toBe('high-root-allay');
    expect(
      [...out.files.keys()].some((k) => k.startsWith('20-3/'))
    ).toBeFalse();
  });

  it('falls back to top pack pack_format when MC version is missing or unknown', () => {
    const top = pack(
      'top',
      'Top',
      { 'assets/minecraft/textures/a.png': 'top' },
      {
        mcmetaJson: JSON.stringify({
          pack: { pack_format: 42, description: 't' }
        })
      }
    );
    const bot = pack(
      'bot',
      'Bot',
      { 'assets/minecraft/textures/b.png': 'bot' },
      {
        mcmetaJson: JSON.stringify({
          pack: { pack_format: 15, description: 'b' }
        })
      }
    );
    const out = mergeResourcePacks([top, bot], '1.99.9');
    const mcmeta = readJson(out.files, 'pack.mcmeta');
    expect(out.packFormat).toBe(42);
    expect(mcmeta.pack.pack_format).toBe(42);
    expect(mcmeta.pack.supported_formats).toEqual({
      min_inclusive: 42,
      max_inclusive: 42
    });
  });

  it('plain-replaces non-JSON assets and warns on malformed mergeable JSON', () => {
    const top = pack('top', 'Top', {
      'assets/minecraft/textures/pig.png': 'top-pig',
      'assets/minecraft/lang/en_us.json': '{bad json'
    });
    const bot = pack('bot', 'Bot', {
      'assets/minecraft/textures/pig.png': 'bot-pig',
      'assets/minecraft/lang/en_us.json': '{"a":"1"}'
    });
    const out = mergeResourcePacks([top, bot]);
    expect(
      dec.decode(out.files.get('assets/minecraft/textures/pig.png')!)
    ).toBe('top-pig');
    expect(dec.decode(out.files.get('assets/minecraft/lang/en_us.json')!)).toBe(
      '{bad json'
    );
    expect(out.warnings.length).toBe(1);
  });
});
