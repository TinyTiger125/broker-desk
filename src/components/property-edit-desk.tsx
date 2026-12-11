"use client";
import { useEffect, useState,type ReactNode } from "react";
import { Card,Collapse, Flex, Row, Col, Segmented, Space, Statistic,Table,Tag, Typography } from "antd";
import { AppstoreOutlined,EditOutlined } from "@ant-design/icons";
import type {Locale} from "@/lib/locale";
const lang={zh:{overview:"物件总览",saved:"已保存的基本信息",field:"字段",value:"已保存值",empty:"未填写",filled:"已填写",labels:["物件名","物件名假名","邮编","地址","区域","号室","用途"],stats:["基本字段","已填字段","空白字段","关联附件"]},ja:{overview:"物件概要",saved:"保存済みの基本情報",field:"項目",value:"保存済みの値",empty:"未入力",filled:"入力済み",labels:["物件名","物件名かな","郵便番号","住居表示","エリア","号室","用途"],stats:["基本項目","入力済み","未入力","添付資料"]},ko:{overview:"매물 개요",saved:"저장된 기본 정보",field:"항목",value:"저장된 값",empty:"미입력",filled:"입력됨",labels:["매물명","매물명 가나","우편번호","주소","지역","호실","용도"],stats:["기본 항목","입력 완료","빈 항목","첨부 자료"]}};
export function PropertyEditDesk({locale,title,name,actions,children,values,files,canEdit}:{locale:Locale;title:string;name:string;actions:ReactNode;children:ReactNode;values:string[];files:number;canEdit:boolean}) {
 const c=lang[locale], [tab,setTab]=useState("edit");const filled=values.filter(v=>v.trim()).length;
 useEffect(()=>{const edit=()=>setTab("edit");window.addEventListener("broker-desk:property-show-edit",edit);window.addEventListener("broker-desk:property-collapse-all",edit);return ()=>{window.removeEventListener("broker-desk:property-show-edit",edit);window.removeEventListener("broker-desk:property-collapse-all",edit)}},[]);
 // Preserve the original form instance and all unsubmitted values while viewing the saved snapshot.
 return <Flex vertical gap="middle"><Flex align="center" justify="space-between" wrap gap="small"><Typography.Title level={1} style={{fontSize:26,margin:0}}>{name}</Typography.Title><Space wrap>{actions}</Space></Flex>
 <Segmented style={{alignSelf:"flex-start"}} value={tab} onChange={setTab} options={[{label:c.overview,value:"overview",icon:<AppstoreOutlined/>},{label:title,value:"edit",icon:<EditOutlined/>}]}/>
 {tab==="overview"&&<><Row gutter={[16,16]}>{[values.length,filled,values.length-filled,files].map((n,i)=><Col key={i} span={6}><Card><Statistic title={c.stats[i]} value={n}/></Card></Col>)}</Row><Card title={c.saved}><Table pagination={false} size="middle" rowKey="field" columns={[{dataIndex:"field",title:c.field},{dataIndex:"value",title:c.value,render:(v:string)=>v||<Tag>{c.empty}</Tag>}]} dataSource={values.map((value,i)=>({value,field:c.labels[i]}))}/></Card></>}
 <div hidden={tab!=="edit"} onInvalidCapture={()=>setTab("edit")} data-native-property-form-area={canEdit?"edit":"read"}>{children}</div></Flex>;
}
export function PropertyIntakePanel({title,sub,children}:{title:string;sub:string;children:ReactNode}){return <Collapse data-object-import-details items={[{key:"read",label:title,extra:<Typography.Text type="secondary">{sub}</Typography.Text>,children}]} />;}
export function PropertyNewTitle({title,help,actions}:{title:string;help:ReactNode;actions:ReactNode}){return <Flex align="center" wrap justify="space-between" gap="middle"><Flex align="center" gap="small"><Typography.Title level={1} style={{margin:0,fontSize:26}}>{title}</Typography.Title>{help}</Flex><Space wrap>{actions}</Space></Flex>}
