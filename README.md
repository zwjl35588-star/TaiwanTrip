# 行程地图

网页以 `index.html` 为入口，可直接部署到静态托管服务。用 `python3 -m http.server 8080 --bind 127.0.0.1` 启动本地预览，然后打开 `http://localhost:8080/`。如果工作目录有私有文件，请从只包含发布文件的目录启动。

## 复制到另一条行程

在 `spots.json` 中维护 `trip`、`DAY_META`、`SPOTS` 和 `plans`。`SPOTS` 是共用景点库，`id` 须唯一。各方案的 `day`、`title` 和 `transit` 决定排期，`must` 和 `optional` 填景点 ID。需要交错排列必去与备选时，可用 `order` 指定该天的完整顺序。`DAY_META` 仍提供颜色、九天模板与返程提示。

3、5、7、9 天沿用原始预设，其余 2–14 天通过 `plan-tools.js` 中的 `buildPlanCatalog` 生成。动态方案将机场作为返程景点，并用隐含的抵达连接闭环。DIY 加天时在末日前插入空槽，移除末日时退回景点到待选池。

出发日期由访客选择，景点可用 `openDays` 声明常规营业星期，`0` 为周日，`6` 为周六。需要区分室内馆舍与户外园区时，可以用 `closureText` 补充提醒。出发日期、打卡和备注保存在该浏览器的本站存储中。

景点的 `image` 指向 `assets/photos/` 中的 JPEG。`imageCredit` 和 `imageAttribution` 记录照片来源、作者及许可。可选的 `imageFocusY` 指定横幅纵向裁切位置，默认为 `50`。本站仅对照片做缩放、JPEG 压缩与横幅显示裁切，各图片依原图许可发布。

台湾行程使用 `"defaultBasemap": "nlsc"`，其他地区可设为 `"osm"`。只有修改页面样式或 Tailwind 类名时，才需要重新生成样式文件。

```sh
npx tailwindcss@3.4.17 -i styles.css -o assets/site.css --minify
```

## 发布

GitHub Pages 可从 `main` 的根目录发布。Cloudflare Pages 直接上传时，将 `index.html`、`app.js`、`live-data.js`、`transit.js`、`transit.json`、`sw.js`、`plan-tools.js`、`travel-board.js`、`hero.js`、`diy.js`、`spots.json`、`board.json` 和 `assets/` 放到同一个干净目录并上传。将发布后的 HTTPS 首页链接贴入 Notion 的 `/embed` 区块。

`?admin=1` 在页面上显示导出按钮。公开部署时，访客可以读取 `spots.json`，因此只应把允许公开的行程字段写入这个文件。原始 CSV 只保存在本机，并由 `.gitignore` 排除。

需要启用 GoatCounter 时，将 `app.js` 顶部的 `GOATCOUNTER_CODE` 填为站点代码，例如 `my-site.goatcounter.com` 对应 `my-site`。留空时，页面不会请求统计脚本。

公告板投稿与全站小红书反馈入口统一使用 `app.js` 顶部的 `XHS_POST_URL`。发布攻略笔记后填写该笔记的完整 HTTPS 链接。编辑部人工筛选评论区投稿，将选中的贴士和作者署名加入 `board.json`，例如将 `author` 填为“小红书 @某同学”。点赞仍保存在当前浏览器。填写 `XHS_ACCOUNT_ID` 后，反馈卡片会显示复制账号的按钮。

工具箱在打开时检查汇率和天气，切换标签不会再次请求。汇率使用 ExchangeRate-API 的更新时间戳，备用数据缓存 24 小时。Open-Meteo 沿线天气缓存 6 小时，其[免费接口](https://open-meteo.com/en/pricing)适用于非商业调用。日照时刻用 NOAA 算法估算，阿里山按[林铁公布的祝山冬季观日时刻](https://afrch.forest.gov.tw/0000300)加入约 5° 的地形修正。实景随地形和天气变化。

V2.4 的 `transit.json` 包含八个区域、23 个景点的区域映射和 14 条双向走廊。票价、距离与车型行情为单程参考预算，可在资料内修改。未收录的区域组合按已有走廊分段估算，包车区间为各段独立预订的合计。同行人数和大行李偏好保存在浏览器，人民币换算沿用本地汇率数据。

在 HTTPS 或 localhost 成功访问一次后，`sw.js` 缓存公开页面、行程和首屏图片，供同一浏览器离线重开。离线仍可查看路线、交通比价、快查器和天文时刻，外部底图瓦片和实时数据按各自状态降级。更新离线资源时同步更新 `sw.js` 的缓存版本。

分享链接将昵称、天数、日期、旅行方式、跳过、DIY 排期、私藏点和每日自填安排编码在 URL 片段中。打开链接会应用这份排期。景点个人备注、已打卡记录和工具箱清单留在原浏览器。旧版 V2.0 的链接仍可读取。DIY 排期按天数和旅行方式保存在本机。

首屏默认使用 `assets/hero/` 的四张本地实景图和 CSS 运镜。需要启用视频时，可放入 `assets/hero-bg.mp4`。照片缩放、压缩并在界面裁切，各原图和许可见 `assets/hero/credits.json`。`assets/og-cover.jpg` 使用台北横幅照片合成，按其 CC BY-SA 3.0 许可发布。安装 Pillow 后可运行 `python3 scripts/make-og-cover.py` 重生成封面。
