# 行程地图

网页以 `index.html` 为入口，可直接部署到静态托管服务。用 `python3 -m http.server 8080 --bind 127.0.0.1` 启动本地预览，然后打开 `http://localhost:8080/`。如果工作目录有私有文件，请从只包含发布文件的目录启动。

## 复制到另一条行程

替换 `spots.json` 中的 `trip`、`DAY_META` 和 `SPOTS`。`trip` 包含页面标题、行程概况、默认底图和可选的工具箱。`DAY_META` 按天数记录日期、标题和颜色。景点的 `day` 对应 `DAY_META` 中的天数，`id` 须唯一。路线按 `SPOTS` 的顺序连接，地图根据景点坐标自动适配视野。返程等无景点安排可以使用 `emptyState`。

台湾行程使用 `"defaultBasemap": "nlsc"`，其他地区可设为 `"osm"`。只有修改页面样式或 Tailwind 类名时，才需要重新生成样式文件。

```sh
npx tailwindcss@3.4.17 -i styles.css -o assets/site.css --minify
```

## 发布

GitHub Pages 可从 `main` 的根目录发布。Cloudflare Pages 直接上传时，将 `index.html`、`app.js`、`spots.json` 和 `assets/` 放到同一个干净目录并上传。将发布后的 HTTPS 首页链接贴入 Notion 的 `/embed` 区块。

`?admin=1` 在页面上显示导出按钮。公开部署时，访客可以读取 `spots.json`，因此只应把允许公开的行程字段写入这个文件。原始 CSV 只保存在本机，并由 `.gitignore` 排除。
