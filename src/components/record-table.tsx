"use client";
import { Empty, Table } from "antd";
import type { HTMLAttributes, ReactNode } from "react";

type Row = { key: string; cells: ReactNode[]; attrs?: HTMLAttributes<HTMLTableRowElement> };
/** Cells are server-rendered slots. Documents and full record objects never cross this boundary. */
export function RecordTable({headings,rows,empty,minWidth=700}:{headings:string[];rows:Row[];empty?:string;minWidth?:number}) {
  return <Table<Row> size="middle" pagination={false} rowKey="key" scroll={{x:minWidth}}
    columns={headings.map((title,i)=>({key:i,title,render:(_,row)=><>{row.cells[i]}</>}))}
    onRow={row=>row.attrs??{}} dataSource={rows} locale={empty?{emptyText:<Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description={empty}/>} : undefined}/>;
}
