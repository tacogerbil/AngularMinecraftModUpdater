import { CollapseState } from './collapse-state';

describe('CollapseState', () => {
  it('starts expanded', () => {
    expect(new CollapseState().isCollapsed('client-side')).toBeFalse();
  });

  it('toggles one section at a time', () => {
    const state = new CollapseState();
    state.toggle('client-side');
    expect(state.isCollapsed('client-side')).toBeTrue();
    expect(state.isCollapsed('unknown')).toBeFalse();
    state.toggle('client-side');
    expect(state.isCollapsed('client-side')).toBeFalse();
  });
});
