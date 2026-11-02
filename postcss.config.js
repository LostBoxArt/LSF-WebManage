import autoprefixer from 'autoprefixer';
import tailwindcss from 'tailwindcss';
import postcssImport from 'postcss-import';
import postcssNesting from 'postcss-nesting';

export default {
  plugins: [
    postcssImport,
    postcssNesting,
    tailwindcss,
    autoprefixer,
  ],
}
