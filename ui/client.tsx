import React from 'react';
import {createRoot} from 'react-dom/client';
import Lab from '../app/lab';
const root=document.getElementById('root')!;
createRoot(root).render(<Lab userName={root.dataset.name||'Public visitor'} signedIn={root.dataset.account==='yes'}/>);
