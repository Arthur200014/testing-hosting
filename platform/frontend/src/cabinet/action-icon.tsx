import './action-icon.css';
import {Icon,type ActionIconName} from './shared/Icon';
export type {ActionIconName} from './shared/Icon';
export function ActionIcon({name}:{name:ActionIconName}){
 return <Icon name={name}/>;
}
