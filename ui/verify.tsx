import React from 'react';
import {createRoot} from 'react-dom/client';
import {Verification} from '../app/verification';
const root=document.getElementById('root')!;
createRoot(root).render(<Verification signedIn={root.dataset.account==='yes'}/>);
