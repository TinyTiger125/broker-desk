"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { Button, Flex, Layout, Menu, Typography, theme, type MenuProps } from "antd";
import { ApartmentOutlined, AppstoreOutlined, CalendarOutlined, FolderOpenOutlined, HomeOutlined, MenuFoldOutlined, MenuUnfoldOutlined, ProfileOutlined, TeamOutlined, UploadOutlined, PrinterOutlined, SettingOutlined } from "@ant-design/icons";
import { AppRouteTitle } from "./app-route-title";
import type { Locale } from "@/lib/locale";

type Item = { href: string; label: string };
const groups = ["case", "party", "property"] as const;

export function navigationKey(path: string, type: string | null) {
  const root = "/" + (path.split("/")[1] || "");
  if (root === "/organize-center" || root === "/relationship-tree")
    return type && ["case","party","client","property"].includes(type) ? (type === "client" ? "party" : type) : "organize";
  if (root === "/properties") return "property";
  if (["/clients","/parties"].includes(root)) return "party";
  if (["/cases","/contracts"].includes(root)) return "case";
  if (root === "/board") return "/";
  if (root === "/calendar") return "/calendar";
  if (["/quotes","/guarantee-applications","/guarantee-forms","/guarantee-g1-slice1"].includes(root)) return "/output-center";
  if (root === "/platform") return path.startsWith("/platform/templates") ? "/platform/templates" : "/platform/accounts";
  return root;
}

export function PropertyNativeShell({ settings, tools, title, links, platformLinks, locale }: {
  settings: ReactNode; tools: ReactNode; title: string; links: Item[]; platformLinks: Item[]; locale: Locale;
}) {
  const path = usePathname(), params = useSearchParams();
  const [fold, setFold] = useState(false);
  const {token: t} = theme.useToken();
  const key = navigationKey(path, params.get("type"));
  const isObjectEditor = /^\/(properties|clients)\/(new$|[^/]+\/edit$)/.test(path);
  const labels = locale === "zh" ? ["案件","人物与法人","物件","展开或收起侧栏"] : locale === "ko" ? ["안건","인물·법인","매물","사이드바 접기 또는 펼치기"] : ["案件","関係者","物件","サイドバーを開閉"];
  const node = (x: Item) => <Link href={x.href} style={{color:"inherit"}}>{x.label}</Link>;
  const icons = [<ProfileOutlined key="c"/>,<TeamOutlined key="t"/>,<HomeOutlined key="p"/>];
  const items: MenuProps["items"] = links.map(x => x.href === "/organize-center"
    ? { key: "organize", icon: <FolderOpenOutlined/>, label: node(x), children: groups.map((g,i) => ({key:g, icon: icons[i], label: node({href:"/organize-center?type="+g,label:labels[i]})})) }
    : { key:x.href, label:node(x), icon:x.href === "/" ? <AppstoreOutlined/> : x.href === "/calendar" ? <CalendarOutlined/> : x.href === "/import-center" ? <UploadOutlined/> : x.href === "/output-center" ? <PrinterOutlined/> : <SettingOutlined/> });
  return <div className="bd-native-property-shell" data-folded={fold} data-object-editor={isObjectEditor || undefined}>
    <Layout.Header data-app-shell-top-occluder style={{paddingInline:t.paddingLG,background:t.colorBgContainer,height:52,lineHeight:"normal",borderBottom:"1px solid "+t.colorSplit}}>
      <Flex align="center" justify="space-between" gap="middle" style={{height:"100%"}}>
        <Flex gap="middle" align="center" className="bd-shell-location">
          <Link href="/" aria-label={title}><Flex gap="small" align="center"><ApartmentOutlined style={{fontSize:23,color:t.colorPrimary}}/><Typography.Text strong style={{fontSize:t.fontSizeLG,whiteSpace:"nowrap"}}>Broker Desk</Typography.Text></Flex></Link>
          <Button type="text" aria-label={labels[3]} aria-expanded={!fold} icon={fold?<MenuUnfoldOutlined/>:<MenuFoldOutlined/>} onClick={()=>setFold(!fold)}/>
          <AppRouteTitle locale={locale}/>
        </Flex>
        <Flex gap="small" align="center" style={{flexShrink:0}}>{tools}{key==="party"&&<span id="subject-topbar-slot"/>}{settings}</Flex>
      </Flex>
    </Layout.Header>
    <Layout.Sider theme="light" width={200} collapsedWidth={72} collapsed={fold} style={{borderInlineEnd:"1px solid "+t.colorSplit}}>
      <Menu mode="inline" inlineCollapsed={fold} defaultOpenKeys={["organize"]} selectedKeys={[key]} items={[...items,...platformLinks.map(x=>({key:x.href,label:node(x),icon:<SettingOutlined/>}))]} style={{borderInlineEnd:0}}/>
    </Layout.Sider>
  </div>;
}
