import { Loader } from '../services/loader.service';
import { compatibleLoaders, neoforgeLoadsForge } from './loader-compat';

describe('compatibleLoaders', () => {
  it('lets Quilt use Fabric builds', () => {
    expect(compatibleLoaders(Loader.quilt, '1.21.1')).toEqual([
      Loader.quilt,
      Loader.fabric
    ]);
  });

  it('lets NeoForge use Forge builds only up to 1.20.1', () => {
    expect(compatibleLoaders(Loader.neoforge, '1.20.1')).toEqual([
      Loader.neoforge,
      Loader.forge
    ]);
    expect(compatibleLoaders(Loader.neoforge, '1.21.1')).toEqual([
      Loader.neoforge
    ]);
    expect(compatibleLoaders(Loader.neoforge, '1.20.2')).toEqual([
      Loader.neoforge
    ]);
  });

  it('keeps Fabric and Forge on their own builds', () => {
    expect(compatibleLoaders(Loader.fabric, '1.21.1')).toEqual([Loader.fabric]);
    expect(compatibleLoaders(Loader.forge, '1.20.1')).toEqual([Loader.forge]);
  });

  it('compares versions numerically', () => {
    expect(neoforgeLoadsForge('1.19.4')).toBeTrue();
    expect(neoforgeLoadsForge('1.20')).toBeTrue();
    expect(neoforgeLoadsForge('1.20.10')).toBeFalse();
    expect(neoforgeLoadsForge('26.1')).toBeFalse();
  });
});
