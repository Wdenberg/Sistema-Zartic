const bytesToBase64=(bytes:Uint8Array)=>btoa(String.fromCharCode(...bytes));
const base64ToBytes=(value:string)=>Uint8Array.from(atob(value),c=>c.charCodeAt(0));
async function masterKey(secret:string){
 const bytes=base64ToBytes(secret);if(bytes.length!==32)throw new Error('Invalid secret-store key');
 return crypto.subtle.importKey('raw',bytes,{name:'AES-GCM'},false,['encrypt','decrypt']);
}
export async function sealCredentials(secret:string,owner:string,value:{apiKey:string,apiToken:string}){
 const key=await masterKey(secret),iv=crypto.getRandomValues(new Uint8Array(12));
 const plaintext=new TextEncoder().encode(JSON.stringify(value));
 const encrypted=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(owner+':auvo:v1')},key,plaintext);
 return JSON.stringify({version:1,iv:bytesToBase64(iv),ciphertext:bytesToBase64(new Uint8Array(encrypted))});
}
export async function unsealCredentials(secret:string,owner:string,value:string){
 const sealed=JSON.parse(value);if(sealed.version!==1)throw new Error('Unsupported secret version');
 const key=await masterKey(secret),iv=base64ToBytes(sealed.iv),ciphertext=base64ToBytes(sealed.ciphertext);
 const decoded=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:new TextEncoder().encode(owner+':auvo:v1')},key,ciphertext);
 const result=JSON.parse(new TextDecoder().decode(decoded));
 if(typeof result.apiKey!=='string'||typeof result.apiToken!=='string')throw new Error('Invalid credentials');
 return result as {apiKey:string,apiToken:string};
}
