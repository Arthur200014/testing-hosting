import assert from 'node:assert/strict';
import {test} from 'node:test';
import {studioPreviewNavigation} from '../lesson-board-ui.mjs';
const pages=Object.freeze([{id:'first'},{id:'second'},{id:'third'}].map(Object.freeze));
const h=(type,props,key)=>({type,props,key});
const setup=pageId=>{const seen=[];const tree=studioPreviewNavigation(h,pages,pageId,id=>seen.push(id),p=>p.id);const [previous,position,next]=tree.props.children;const [select,progress]=position.props.children;return {tree,seen,previous,select,progress,next};};
test('current scene, named options, progress, and directional navigation remain local',()=>{const {seen,previous,select,progress,next}=setup('second');assert.equal(select.props.value,'second');assert.deepEqual(select.props.children.map(o=>o.props.children),['1/3 · first','2/3 · second','3/3 · third']);assert.equal(progress.props.value,2);assert.equal(progress.props.max,3);previous.props.onClick();next.props.onClick();select.props.onChange({target:{value:'second'}});assert.deepEqual(seen,['first','third','second']);assert.deepEqual(pages.map(p=>p.id),['first','second','third']);});
test('start and end boundaries, published default first stage, no out-of-range transition',()=>{const a=setup(undefined),b=setup('third');assert.equal(a.select.props.value,'first');assert.equal(a.previous.props.disabled,true);a.previous.props.onClick();assert.deepEqual(a.seen,[]);assert.equal(b.next.props.disabled,true);b.next.props.onClick();assert.deepEqual(b.seen,[]);});
