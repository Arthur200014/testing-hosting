import type {ComponentPropsWithoutRef,Ref} from 'react';
import {Icon,type IconName} from './Icon';
import './chapter-title.css';

type ChapterTone='neutral'|'lesson'|'wait'|'review'|'library'|'results';

/** One recognizable tab marker. The heading text and its focus target stay native. */
export function ChapterTitle({icon,tone='neutral',headingRef,children,className,...heading}:
 ComponentPropsWithoutRef<'h1'>&{icon:IconName;tone?:ChapterTone;headingRef?:Ref<HTMLHeadingElement>}){
 return <h1 {...heading} ref={headingRef} className={'tas-chapter-title'+(className?' '+className:'')} data-chapter-tone={tone}>
  <span className="tas-chapter-mark" aria-hidden="true"><Icon name={icon} kind="material"/></span>
  <span className="tas-chapter-label">{children}</span>
 </h1>;
}
