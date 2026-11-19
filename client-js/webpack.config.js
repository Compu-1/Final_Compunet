const path = require('path');
const HtmlWebpackPlugin = require('html-webpack-plugin');

module.exports = (env, argv) => ({
  // Punto de entrada: desde aquí Webpack sigue todos los import
  entry: './src/index.js',

  // Salida: un solo bundle en dist/
  output: {
    path: path.resolve(__dirname, 'dist'),
    filename: 'bundle.[contenthash].js',
    clean: true, // borra dist/ antes de cada build
  },

  module: {
    rules: [
      // Permite hacer import './archivo.css' desde JS
      { test: /\.css$/i, use: ['style-loader', 'css-loader'] },
    ],
  },

  resolve: {
    // La librería ice trae código para Node (TCP con 'net' y 'fs').
    // En el navegador no existen, así que se reemplazan por módulos vacíos:
    // en el navegador Ice usa WebSocket.
    fallback: { net: false, fs: false },
  },

  plugins: [
    // Copia src/index.html a dist/ e inyecta el <script> del bundle automáticamente
    new HtmlWebpackPlugin({ template: './src/index.html' }),
  ],

  devServer: {
    port: 3000,
    open: true, // abre el navegador solo
    hot: true,
  },

  devtool: argv.mode === 'development' ? 'eval-source-map' : false,

  // La librería ice pesa ~1 MB; se desactiva el aviso de tamaño para no ensuciar la salida
  performance: { hints: false },

  // El código generado por slice2js usa 'require' de forma dinámica para funcionar
  // también en Node; en el navegador no se usa esa rama, así que el aviso se ignora.
  ignoreWarnings: [{ module: /generated/, message: /Critical dependency/ }],
});
