# 实时热搜资讯

聚合百度、微博、知乎、B站、抖音、头条等平台实时热搜数据，简约优雅的单页应用。

## 快速开始

```bash
npm install
npm start
```

访问 `http://localhost:3000`

## 部署

### Docker（推荐）

```bash
# 构建镜像
npm run docker:build

# 启动容器
npm run docker:run

# 停止容器
npm run docker:stop
```

手动执行：

```bash
docker build -t hyper-hot .
docker run -d -p 3000:3000 --name hyper-hot hyper-hot
```

### PM2

```bash
npm install -g pm2
pm2 start server.js --name hyper-hot
pm2 save
pm2 startup
```

### 环境变量

| 变量 | 默认值 | 说明 |
|---|---|---|
| `PORT` | `3000` | 服务端口 |
| `CACHE_TTL` | `300000` | 缓存时间（毫秒） |

示例：

```bash
PORT=8080 CACHE_TTL=600000 npm start
```

### Nginx 反向代理

```nginx
server {
    listen 80;
    server_name example.com;

    location / {
        proxy_pass http://127.0.0.1:3000;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
    }
}
```

## 数据源

| 平台 | 接口 | 缓存 |
|---|---|---|
| 微博热搜 | UAPIS | 5 min |
| 百度热搜 | 百度官方 API | 5 min |
| 知乎热榜 | UAPIS | 5 min |
| B站热搜 | B站官方 API | 5 min |
| 抖音热搜 | UAPIS | 5 min |
| 头条热搜 | UAPIS | 5 min |

## 技术栈

- **后端**: Node.js + Express，内置内存缓存与请求锁，避免接口风控
- **前端**: 原生 HTML/CSS/JS，无框架依赖

## 项目结构

```
├── package.json
├── server.js          # Express 服务 + 缓存 + API 代理
├── Dockerfile
├── .dockerignore
└── public/
    ├── index.html     # 主页面
    ├── style.css      # 样式
    └── app.js         # 前端交互
```
