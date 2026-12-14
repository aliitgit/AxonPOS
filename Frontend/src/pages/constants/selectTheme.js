export const selectTheme = (theme) => ({
  ...theme,
  colors: {
    ...theme.colors,
    primary: 'var(--theme-color)',
    primary25: 'var(--theme-color-soft)',
    primary50: 'var(--page-hover)',
    danger: 'var(--page-danger)',
    dangerLight: 'var(--page-danger-soft)',
    neutral0: 'var(--page-panel)',
    neutral5: 'var(--page-subtle)',
    neutral10: 'var(--page-border)',
    neutral20: 'var(--page-border)',
    neutral30: 'var(--page-muted)',
    neutral40: 'var(--page-muted)',
    neutral50: 'var(--page-muted)',
    neutral60: 'var(--page-secondary)',
    neutral80: 'var(--page-text)',
  },
});

export const customerSelectStyles = {
  control: (base, state) => ({
    ...base,
    minHeight: 44,
    borderRadius: 12,
    borderColor: state.isFocused ? 'var(--theme-color)' : 'var(--page-border)',
    backgroundColor: state.isFocused ? 'var(--page-panel)' : 'var(--page-subtle)',
    boxShadow: state.isFocused ? '0 0 0 4px var(--theme-color-soft)' : 'none',
    '&:hover': { borderColor: state.isFocused ? 'var(--theme-color)' : 'var(--page-muted)' },
    fontSize: 'calc(var(--app-font-size) * 13 / 14)',
    fontWeight: 600,
  }),
  valueContainer: (base) => ({ ...base, padding: '0 12px' }),
  menu: (base) => ({ ...base, textAlign: 'right', zIndex: 50, borderRadius: 14 }),
  option: (base, state) => ({
    ...base,
    fontSize: 'calc(var(--app-font-size) * 13 / 14)',
    fontWeight: state.isSelected ? 700 : 500,
    color: state.isSelected ? 'var(--theme-on-color)' : 'var(--page-text)',
  }),
};
