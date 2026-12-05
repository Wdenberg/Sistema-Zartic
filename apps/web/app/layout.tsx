import type { Metadata } from "next";
import './processes.css';
import './recruitment.css';
export const metadata: Metadata={title:"Zartic 360° · Gestão interna",description:"Gestão interna de clientes, atendimentos e relatórios mensais Zartic.",robots:{index:false,follow:false},icons:{icon:"/favicon.svg"}};
export default function RootLayout({children}:{children:React.ReactNode}){return <html lang="pt-BR"><head><link rel="stylesheet" href="/styles.css"/><link rel="stylesheet" href="/internal.css?v=6"/></head><body>{children}</body></html>}
