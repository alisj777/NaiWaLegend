import { defineConfig } from 'vite';
import { resolve } from 'node:path';

// base './' 让构建产物可以直接部署到 GitHub Pages 子路径（3D 页面里的模型 / 声音 / 图片路径也都写成相对路径）
// 多页面：首页（2D 菜单）+ 3D 版第一到四章（ch1～ch4.html）。其他 *3d.html 是开发时看模型用的，不打包
export default defineConfig({
  base: './',
  build: {
    rollupOptions: {
      input: {
        index: resolve(__dirname, 'index.html'),
        ch1: resolve(__dirname, 'ch1.html'),
        ch2: resolve(__dirname, 'ch2.html'),
        ch3: resolve(__dirname, 'ch3.html'),
        ch4: resolve(__dirname, 'ch4.html'),
      },
    },
  },
});
