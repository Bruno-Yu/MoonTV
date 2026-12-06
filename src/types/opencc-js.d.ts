// opencc-js ships types via package "exports", which moduleResolution "node" cannot read.
declare module 'opencc-js/cn2t' {
  type Locale = 'cn' | 'tw' | 'twp' | 'hk' | 'jp' | 't';
  export function Converter(options: {
    from: Locale;
    to: Locale;
  }): (text: string) => string;
}
