import type {Block} from './practice-api';

// Distinct plain-text blocks have a line boundary. Never join paragraph rows or
// add a break next to inline math, images or attachments; explicit source lines stay.
export function practiceTextBoundary(previous:Block|undefined,current:Extract<Block,{type:'text'}>):string{
 return previous?.type==='text'&&!/[\r\n]\s*$/.test(previous.text)&&!/^\s*[\r\n]/.test(current.text)?'\n':'';
}
