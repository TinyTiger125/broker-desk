"use client";
import {useId,useState,type ReactNode} from "react";
import {Button,Card,Flex,Input,Select,Typography} from "antd";
import {useFormStatus} from "react-dom";
type Props={title:string;description:string;children:ReactNode;action:(data:FormData)=>Promise<void>;targetType?:"party"|"property"|"case";targetId:string;canWrite:boolean;options:{value:string;label:string}[];fileLabel:string;categoryLabel:string;uploadLabel:string};
function Submit({label}:{label:string}) {const {pending}=useFormStatus();return <Button htmlType="submit" loading={pending}>{label}</Button>}
export function SubjectAttachmentPanel(p:Props){
 const id=useId();const [category,setCategory]=useState("other");
 return <Card id="object-attachments" title={p.title}><Typography.Paragraph type="secondary">{p.description}</Typography.Paragraph>{p.children}{p.canWrite&&<form action={p.action}><input type="hidden" name="targetType" value={p.targetType ?? "party"}/><input type="hidden" name="targetId" value={p.targetId}/><input type="hidden" name="category" value={category}/><Flex align="end" wrap gap="middle" style={{marginTop:16}}><Flex vertical gap={4}><label htmlFor={id+"-category"}>{p.categoryLabel}</label><Select id={id+"-category"} value={category} options={p.options} onChange={setCategory} style={{minWidth:160}}/></Flex><Flex vertical gap={4}><label htmlFor={id+"-file"}>{p.fileLabel}</label><Input id={id+"-file"} required name="attachmentFile" type="file" accept="application/pdf,image/jpeg,image/png,image/webp,image/heic,.xlsx"/></Flex><Submit label={p.uploadLabel}/></Flex></form>}</Card>;
}
