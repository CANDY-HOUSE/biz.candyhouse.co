import { createTheme } from '@mui/material';

const palette = {
  primary: {
    light: '#68c6c8',
    main: '#28aeb1',
    dark: '#1d7f7f',
  },
  secondary: {
    light: '#F1F1F1',
    main: '#F1F1F1',
    other: '#cccccc',
  },
  success: {
    main: '#68C6C8',
  },
  title: {
    main: '#333333',
    light: '#666666',
    other: '#999999',
  },
  info: {
    light: '#cccccc',
    main: '#666666',
  },
  warn: {
    main: '#f3dd71',
  },
  error: {
    light: '#db807c',
    main: '#CC4A44',
  },
};

const darkPalette = {
  ...palette,
  mode: 'dark',
  secondary: {
    light: '#2C2C2E',
    main: '#2C2C2E',
    other: '#48484A',
  },
  title: {
    main: '#EBEBF5',
    light: '#AEAEB2',
    other: '#8E8E93',
  },
  info: {
    light: '#636366',
    main: '#AEAEB2',
  },
  background: {
    default: '#000000',
    paper: '#1C1C1E',
  },
  text: {
    primary: '#FFFFFF',
    secondary: 'rgba(235,235,245,0.6)',
    disabled: 'rgba(235,235,245,0.3)',
  },
  divider: 'rgba(84,84,88,0.6)',
};

const createAppTheme = (palette) =>
  createTheme({
    palette,
    typography: {
      // letterSpacing: '10px',
      fontFamily: "'Noto Sans JP', sans-serif",
      h2: {
        fontSize: '22px',
        fontWeight: 'bold',
      },
      h3: {
        fontSize: '18px',
        fontWeight: 'bolder',
      },
      h4: {
        fontSize: '16px',
      },
      h5: {
        fontSize: '14px',
      },
      h6: {
        fontSize: '12px',
      },
      button: {
        textTransform: 'none',
      },
    },
    components: {
      MuiCircularProgress: {
        // One size and one colour for every spinner; a call states its own only where its place needs another (inside
        // a button or a row, over video).
        defaultProps: { size: 24 },
        styleOverrides: {
          root: ({ theme }) => ({ color: theme.palette.primary.main }),
        },
      },
      MuiButtonBase: {
        // A bare ButtonBase is a <button>, which the browser draws in its own font; its text follows the app's.
        styleOverrides: { root: { fontFamily: 'inherit' } },
      },
      MuiCssBaseline: {
        styleOverrides: {
          '.ptr--ptr': {
            boxShadow: 'none !important',
          },
        },
      },
      MuiTypography: {
        styleOverrides: {
          root: {
            letterSpacing: '0.02rem',
          },
        },
      },
      MuiTextField: {
        styleOverrides: {
          root: ({ theme }) => {
            const fill = theme.palette.mode === 'dark' ? '#2C2C2E' : '#FAFAFA';
            return {
              '& .MuiFilledInput-root': {
                backgroundColor: fill,
                '&:after': {
                  borderBottomColor: '#28aeb1',
                },
                '&:hover:not(.Mui-disabled):before': {
                  borderBottomColor: '#28aeb1',
                },
                '&:before': {
                  borderBottomColor: fill,
                },
              },
            };
          },
        },
      },
      MuiCardHeader: {
        styleOverrides: {
          root: {
            margin: '0px',
            padding: '0px',
          },
        },
      },
      MuiCardContent: {
        styleOverrides: {
          root: {
            margin: '0px',
            padding: '5px',
            '&:last-child': {
              paddingBottom: 0,
            },
            overflow: 'unset',
          },
        },
      },
      MuiCard: {
        styleOverrides: {
          root: {
            borderRadius: '0%',
            margin: '0px',
            padding: '16px',
          },
        },
        defaultProps: {
          elevation: 0,
        },
      },
      MuiFormLabel: {
        styleOverrides: {
          asterisk: {
            color: '#d32f2f',
          },
        },
      },
    },
  });

const theme = createAppTheme(palette);
export const darkTheme = createAppTheme(darkPalette);
export const themeFor = (appearance) => (appearance === 'dark' ? darkTheme : theme);

export default theme;
