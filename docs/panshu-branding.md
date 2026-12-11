# 磐枢 Console 品牌化

本次修改基于当前 KubeSphere 3.4 Console，修改日期为 2026-12-07。

## 品牌配置

`server/config.yaml` 的 `client` 节点提供以下默认值：

- `title`：磐枢，用于浏览器标题和平台名称。
- `logo`：`/assets/panshu-logo.svg`，浅色背景字标。
- `logoLight`：`/assets/panshu-logo-light.svg`，应用商店深色背景字标。
- `sourceUrl`：默认留空；发布时应配置为实际交付版本 Console 的对应源码获取地址。上游仓库不能代替磐枢修改版本的对应源码。

登录、确认登录、密码确认、平台信息和关于页面使用内置磐枢字标；顶部导航允许通过配置覆盖。SVG 字标当前使用系统中文字体，部署环境字体不同可能造成字形差异，品牌定稿后建议将文字转为路径。

浏览器图标及集群组件图标使用 `src/assets/panshu-icon.svg`。新增 SVG 会由现有生产构建复制到 `dist/assets`。

## 兼容范围

仅调整可见品牌名称、图像、介绍及支持页面。原有 API、CRD Group、命名空间、OAuth 客户端、会话键、组件类型和版本字段保留，以继续兼容现有后端。

支持页面保留明确标注的上游项目及文档资源，移除上游企业版、云服务和商业工单推广。配置中的历史 `supportLinks` 暂时保留，当前支持页面不再使用它们。磐枢自己的支持地址确定后再接入。

## 开源归属

保留原有 LICENSE 和文件版权声明。关于及支持页面说明基于 KubeSphere 二次开发；Console 继续遵循原有 GNU AGPL 条款。品牌修改不表示整个磐枢产品开源。

## 验收

安装项目依赖并构建后，检查登录、确认登录、密码确认、首页导航、应用商店、平台信息、关于、支持、终端和错误页。检查简体中文、繁体中文、英文以及其他启用语言，并确认登录与集群请求仍使用原有协议标识。

上线前配置实际 Console 对应源码入口，并核实部署挂载的配置没有覆盖品牌默认值。

## 本机 Docker 打包

构建与运行阶段统一使用当前官方 `node:alpine`，不依赖旧的 `console-base` 镜像。2026-12-07 已验证拉取版本为 Node 26.14.0 / Alpine 3.25.0。

在 Console 根目录执行（代理端口按本机配置调整）：

```powershell
$env:HTTP_PROXY = 'http://127.0.0.1:7897'
$env:HTTPS_PROXY = 'http://127.0.0.1:7897'
docker build --pull --build-arg HTTP_PROXY=http://host.docker.internal:7897 --build-arg HTTPS_PROXY=http://host.docker.internal:7897 -f build/Dockerfile.panshu -t ps-console:v1.0.0 .
```

命令行代理用于查询镜像仓库；容器内代理使用 `host.docker.internal` 访问 Windows 代理。构建代理参数不作为运行镜像的环境变量保留。无需代理的环境可以省略这两个构建参数及环境变量。

旧 HappyPack 已从构建配置移除，改用 Babel loader。Webpack 4 的部分 loader 仍使用 MD4 作为构建缓存键，因此仅构建命令启用 OpenSSL legacy provider；运行镜像不设置 `NODE_OPTIONS`。

构建使用 Yarn 1.22.22 和当前 `yarn.lock` 安装依赖。Node Sass 已替换为 Dart Sass，Webpack 更新到兼容当前 Node 的 4.47.0。新镜像不再包含 Node 14；这不代表旧项目的所有 npm 依赖已经完成安全升级，也不等于零漏洞。

运行端口为 `8000`。登录测试可映射到本机：

```powershell
docker run --rm -p 127.0.0.1:30880:8000 ps-console:v1.0.0
```

访问 `http://localhost:30880/login`。实际登录及平台操作仍需要可访问的 ks-apiserver，后端地址和其他部署配置按原有方式配置。

镜像内附带 LICENSE 和当前 Console 源码包，构建时将镜像中的默认 `sourceUrl` 设置为 `/public/panshu-console-source.tar.gz`。若部署时整体覆盖 `server/config.yaml`，应同时保留该入口或提供等效的对应源码地址。
