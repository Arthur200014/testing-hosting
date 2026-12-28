import {Component,Fragment,type ReactNode} from 'react';
import {Button} from '../Button';
import {ErrorState} from '../ReadState';

// A failure inside the deferred Practice view must never unmount the cabinet
// shell. Keep navigation available; retry only this read-only route.
export class PracticeRouteBoundary extends Component<{children:ReactNode},{failed:boolean;attempt:number}>{
 state={failed:false,attempt:0};
 static getDerivedStateFromError(){return {failed:true};}
 render(){
  if(this.state.failed)return <section aria-label="Практика"><h1>Практика</h1><ErrorState>Не удалось открыть практику. <Button type="button" onClick={()=>this.setState(s=>({failed:false,attempt:s.attempt+1}))}>Повторить</Button></ErrorState></section>;
  return <Fragment key={this.state.attempt}>{this.props.children}</Fragment>;
 }
}
