"use client";
import { useState } from "react";
import { Button, Flex, Input, Select, Space, Typography } from "antd";
import { SearchOutlined } from "@ant-design/icons";
type Option = {label:string;value:string};
type Filter = {name:string;label:string;value:string;options:Option[]};
function Choice({field}:{field:Filter}) {
  const [value,setValue]=useState(field.value);
  return <Flex vertical gap={4}><label htmlFor={"list-filter-"+field.name}>{field.label}</label><input type="hidden" name={field.name} value={value}/><Select id={"list-filter-"+field.name} value={value} onChange={setValue} options={field.options} style={{minWidth:150}}/></Flex>;
}
export function PropertyListFilters({action,query,label,placeholder,fields,hidden,submit,clear,clearHref}:{action:string;query:string;label:string;placeholder:string;fields:Filter[];hidden?:Record<string,string>;submit:string;clear:string;clearHref?:string}) {
  return <form action={action} method="get" data-organize-object-filters={action==="/organize-center"||undefined}><Flex align="end" gap="middle" wrap>{Object.entries(hidden??{}).map(([key,value])=><input type="hidden" key={key} name={key} value={value}/>)}<Flex vertical gap={4} style={{flex:"1 1 240px"}}><Typography.Text><label htmlFor="native-property-query">{label}</label></Typography.Text><Input id="native-property-query" name="q" defaultValue={query} placeholder={placeholder} allowClear /></Flex>{fields.map(field=><Choice key={field.name+field.value} field={field}/>)}<Space><Button htmlType="submit" type="primary" icon={<SearchOutlined/>}>{submit}</Button>{clearHref&&<Button href={clearHref}>{clear}</Button>}</Space></Flex></form>;
}
