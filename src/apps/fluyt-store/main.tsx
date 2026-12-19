import { createFluytApp } from '@fluyt/app-kit'
import { app } from './app'
import StoreApp from './StoreApp'

createFluytApp({ meta: app, component: StoreApp })
