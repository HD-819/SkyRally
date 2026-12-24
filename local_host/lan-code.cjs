// Encode a private IPv4 address, not a secret. The LAN listener always uses 8788
// for number-only joins. No Internet directory, subnet probing or UDP helper.
const short = ['192.168','10.0','10.1',...Array.from({length:10},(_,i)=>`172.${16+i}`)];
function encode(ip){
  const [a,b,c,d]=ip.split('.').map(Number), tail=c*256+d;
  const index=short.indexOf(`${a}.${b}`);
  if(index>=0)return String(100000+index*65536+tail);
  if(a===10)return String(10000000+b*65536+tail);
  if(a===172&&b>=16&&b<=31)return String(30000000+(b-16)*65536+tail);
  return null;
}
function decode(code){
  if(!/^(?:\d{6}|\d{8})$/.test(code))return null;
  const n=Number(code), base=n>=30000000?30000000:n>=10000000?10000000:100000;
  const i=Math.floor((n-base)/65536), tail=(n-base)%65536;
  const prefix=base===100000?short[i]:base===10000000&&i<256?`10.${i}`:base===30000000&&i<16?`172.${16+i}`:null;
  if(!prefix)return null;
  const ip=`${prefix}.${tail>>8}.${tail%256}`;
  return encode(ip)===code?ip:null;
}
module.exports={encode,decode,port:8788};
